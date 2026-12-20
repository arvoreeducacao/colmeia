import { createHash, randomUUID } from 'node:crypto'
import { PutObjectCommand } from '@aws-sdk/client-s3'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createFakeGateway } from '../agents/fake-gateway.js'
import { SessionStore } from '../auth/sessions.js'
import { sealCaseOnce } from '../compliance/case.js'
import { ComplianceStore } from '../compliance/store.js'
import { createComplianceVault } from '../compliance/vault.js'
import type { Config } from '../config.js'
import { createConversationsModule } from '../conversations/index.js'
import { people } from '../core/fixtures.js'
import { CoreStore } from '../core/store.js'
import type { Person } from '../core/types.js'
import type { Pool } from '../db/pool.js'
import { openTestDatabase, testDatabaseUrl } from '../db/test-database.js'
import {
  deriveRecoveryKeyPair,
  deriveReporterKeyPair,
  generateKeyPair,
  generateRecoveryCode,
  type HolderKey,
  type KeyPair,
  openFor,
  randomBytes,
  rewrapKey,
  type SealSubject,
  sealFor,
  toBase64Url,
  unwrapWithPasskey,
  wrapWithPasskey,
} from '../e2e/index.js'
import { createTestVault } from '../security/testing.js'
import { createApp } from '../server/app.js'
import { createListeningModule, type ListeningModule } from './index.js'

const config: Config = {
  port: 3000,
  baseUrl: 'https://people.example.com',
  sessionSecret: 'a'.repeat(32),
  google: {
    clientId: 'client-id',
    clientSecret: 'client-secret',
    allowedDomains: ['example.com'],
    callbackPath: '/auth/google/callback',
  },
  roleGrants: {},
}

const renato = '00000000-0000-4000-8000-0000000000c1'
const rosa = '00000000-0000-4000-8000-0000000000c2'
const rui = '00000000-0000-4000-8000-0000000000c3'
const cost = { m: 8 * 1024, t: 1, p: 1 }

const person = (id: string, name: string, leaderId: string | null): Person => ({
  id,
  name,
  preferredName: null,
  workEmail: `${name.toLowerCase()}@example.com`,
  positionId: null,
  teamId: null,
  leaderId,
  status: 'active',
  startDate: '2025-01-06',
  endDate: null,
})

type Sealed = { ciphertext: string; envelope: string | null } | null
type Detail = {
  id: string
  content: string
  reporter: unknown
  sealed: { content: Sealed; reporter: Sealed }
  holders: {
    keyId: string | null
    recipients: { keyId: string; personId: string; publicKey: string }[]
    recovery: { id: string; publicKey: string } | null
    reporter: { id: string; publicKey: string } | null
  }
  messages: { id: string; author: string; text: string; sealed: string | null; envelope: string | null }[]
  openings: { person: { id: string } | null; allowed: boolean }[]
}

describe.skipIf(!testDatabaseUrl)('the listening channel sealed end to end', () => {
  let pool: Pool
  let close: () => Promise<void>
  let app: ReturnType<typeof createApp>
  let listening: ListeningModule
  let sessions: SessionStore
  let coreStore: CoreStore
  let fieldVault: Awaited<ReturnType<typeof createTestVault>>
  const notices: { userId: string; text: string }[] = []

  const call = async (as: string, method: string, path: string, body?: unknown) => {
    const response = await app.request(path, {
      method,
      headers: {
        cookie: `colmeia_session=${(await sessions.create(as)).token}`,
        'content-type': 'application/json',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    return { status: response.status, body: await response.json() }
  }

  const form = async (path: string, fields: [string, string][]) => {
    const response = await app.request(path, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(fields).toString(),
    })
    return { status: response.status, html: await response.text() }
  }

  const noticesTo = (name: string) => notices.filter((notice) => notice.userId === `U-${name}@example.com`)

  class Browser {
    keyId = randomUUID()
    pair: KeyPair = generateKeyPair()
    prf = randomBytes(32)
    credential = toBase64Url(randomBytes(16))
    prfSalt = toBase64Url(randomBytes(32))
    pin = '482913'

    constructor(readonly personId: string) {}

    get me() {
      return { kind: 'recipient' as const, id: this.keyId, privateKey: this.pair.privateKey }
    }

    async register(replace = false) {
      const wrap = await wrapWithPasskey({
        privateKey: this.pair.privateKey,
        keyId: this.keyId,
        credentialId: this.credential,
        prfSalt: this.prfSalt,
        prfOutput: this.prf,
        pin: this.pin,
        cost,
      })
      return call(this.personId, 'PUT', '/api/listening/keys/me', {
        keyId: this.keyId,
        publicKey: toBase64Url(this.pair.publicKey),
        wrap,
        replace,
      })
    }

    async unlock(): Promise<Uint8Array> {
      const status = await call(this.personId, 'GET', '/api/listening/keys/me')
      const wrap = status.body.key.wraps[0]
      return unwrapWithPasskey({
        wrap,
        keyId: status.body.key.id,
        prfOutput: this.prf,
        pin: this.pin,
        publicKey: this.pair.publicKey,
      })
    }

    async detail(reportId: string): Promise<Detail> {
      const response = await call(this.personId, 'GET', `/api/listening/reports/${reportId}`)
      expect(response.status).toBe(200)
      return response.body
    }

    async read(reportId: string) {
      const detail = await this.detail(reportId)
      const open = (ciphertext: string, envelope: string | null, subject: SealSubject) =>
        envelope
          ? openFor(ciphertext, envelope, subject, this.me, this.pair.privateKey)
          : Promise.resolve(null)
      return {
        detail,
        content: detail.sealed.content
          ? await open(detail.sealed.content.ciphertext, detail.sealed.content.envelope, {
              kind: 'report',
              id: reportId,
              field: 'content',
            })
          : detail.content,
        reporterId: detail.sealed.reporter
          ? await open(detail.sealed.reporter.ciphertext, detail.sealed.reporter.envelope, {
              kind: 'report',
              id: reportId,
              field: 'reporter',
            })
          : null,
        messages: await Promise.all(
          detail.messages.map((message) =>
            message.sealed
              ? open(message.sealed, message.envelope, { kind: 'message', id: message.id, field: 'text' })
              : Promise.resolve(message.text),
          ),
        ),
      }
    }

    async reply(reportId: string, text: string, reporterPersonId?: string, id = randomUUID()) {
      const detail = await this.detail(reportId)
      const holders: HolderKey[] = [
        ...detail.holders.recipients.map((item) => ({
          kind: 'recipient' as const,
          id: item.keyId,
          publicKey: fromB64(item.publicKey),
        })),
        ...(detail.holders.recovery
          ? [
              {
                kind: 'recovery' as const,
                id: detail.holders.recovery.id,
                publicKey: fromB64(detail.holders.recovery.publicKey),
              },
            ]
          : []),
        ...(detail.holders.reporter
          ? [
              {
                kind: 'reporter' as const,
                id: detail.holders.reporter.id,
                publicKey: fromB64(detail.holders.reporter.publicKey),
              },
            ]
          : []),
      ]
      const sealed = await sealFor(text, { kind: 'message', id, field: 'text' }, holders)
      return call(this.personId, 'POST', `/api/listening/reports/${reportId}/messages`, {
        id,
        sealed: sealed.ciphertext,
        envelopes: sealed.envelopes,
        reporterPersonId,
      })
    }

    async syncGrants(): Promise<number> {
      let total = 0
      for (let round = 0; round < 10; round++) {
        const pending = await call(this.personId, 'GET', '/api/listening/grants/pending')
        if (pending.body.grants.length === 0) return total
        const grants = await Promise.all(
          pending.body.grants.map(
            async (grant: {
              subject: SealSubject
              viewerEnvelope: string
              target: { kind: 'recipient' | 'recovery' | 'reporter'; id: string; publicKey: string }
            }) => ({
              subject: grant.subject,
              target: grant.target,
              wrapped: (
                await rewrapKey(grant.viewerEnvelope, grant.subject, this.me, {
                  kind: grant.target.kind,
                  id: grant.target.id,
                  publicKey: fromB64(grant.target.publicKey),
                })
              ).wrapped,
            }),
          ),
        )
        const posted = await call(this.personId, 'POST', '/api/listening/grants', { grants })
        expect(posted.status).toBe(200)
        total += posted.body.created
      }
      return total
    }
  }

  const fromB64 = (value: string) => Uint8Array.from(Buffer.from(value, 'base64url'))

  const rita = new Browser(people.recipient)
  const renatoBrowser = new Browser(renato)
  const rosaBrowser = new Browser(rosa)
  let legacy = { id: '', protocol: '', key: '' }
  let hidden = { id: '', protocol: '', key: '' }
  let identified = { id: '', protocol: '', key: '' }

  const follow = async (protocol: string, key: string) =>
    (
      await form('/public/listening/follow', [
        ['protocol', protocol],
        ['key', key],
      ])
    ).html

  beforeAll(async () => {
    const db = await openTestDatabase()
    pool = db.pool
    close = db.close
    const vault = await createTestVault(pool)
    const core = new CoreStore(pool, vault)
    coreStore = core
    fieldVault = vault
    sessions = new SessionStore(pool)
    await core.upsertPerson(person(people.ceo, 'Ana', null))
    await core.upsertPerson(person(people.analyst, 'Bruna', people.ceo))
    await core.upsertPerson(person(people.peopleTeam, 'Lia', people.ceo))
    await core.upsertPerson(person(people.recipient, 'Rita', people.ceo))
    await core.upsertPerson(person(renato, 'Renato', people.ceo))
    await core.upsertPerson(person(rosa, 'Rosa', people.ceo))
    await core.upsertPerson(person(rui, 'Rui', people.ceo))
    await core.upsertPerson(person(people.admin, 'Otto', people.ceo))
    await sessions.grantRole(people.peopleTeam, 'people_team')
    await sessions.grantRole(people.admin, 'admin')
    listening = createListeningModule({
      pool,
      core,
      vault,
      roles: sessions,
      slack: {
        direct: {
          userByEmail: async (email) => `U-${email}`,
          direct: async (userId, message) => {
            notices.push({ userId, text: message.text })
            return { channel: `D-${userId}`, ts: String(notices.length) }
          },
        },
        threads: { unlink: async () => {} },
      },
      baseUrl: config.baseUrl,
      timeZone: 'America/Sao_Paulo',
      reporterCost: cost,
    })
    app = createApp({ config, core, sessions, listening })
    for (const id of [people.recipient, renato, rosa])
      await call(people.peopleTeam, 'PUT', `/api/listening/recipients/${id}`)
  })

  afterAll(async () => {
    listening.service.stopCleaner()
    await close()
  })

  it('keeps the server sealing while nobody has a key and converts it once somebody does', async () => {
    const submitted = await listening.service.submit({
      text: 'Relato guardado antes das chaves.',
      excluded: [],
      channel: 'web',
      reporterId: null,
    })
    legacy = { id: submitted.report.id, protocol: submitted.report.protocol, key: submitted.key }
    expect(submitted.report.content).toMatch(/^enx1\./)
    expect(submitted.report.reporterPublicKey).toBeNull()
    expect((await call(people.recipient, 'GET', `/api/listening/reports/${legacy.id}`)).body).toMatchObject({
      content: 'Relato guardado antes das chaves.',
      sealed: { content: null, reporter: null },
    })
    expect((await call(people.recipient, 'GET', '/api/listening/keys/me')).body.key).toBeNull()
    expect((await call(people.admin, 'GET', '/api/listening/keys/me')).status).toBe(403)
    expect(await listening.service.convertLegacy()).toBe(0)
  })

  it('registers a key, tells every recipient with the fingerprint and refuses a second key without replace', async () => {
    const registered = await rita.register()
    expect(registered.status).toBe(200)
    expect(registered.body.key).toMatchObject({ id: rita.keyId, publicKey: toBase64Url(rita.pair.publicKey) })
    expect(registered.body.key.wraps).toHaveLength(1)
    expect(registered.body.key.wraps[0]).toMatchObject({ mode: 'passkey', credentialId: rita.credential })
    const text = noticesTo('renato').at(-1)?.text ?? ''
    expect(text).toContain('Rita ativou a chave de leitura')
    expect(text).toContain(registered.body.key.fingerprint)
    expect(JSON.stringify(notices)).not.toContain(toBase64Url(rita.pair.publicKey))
    expect((await rita.register()).status).toBe(409)
    const rows = await pool.query('SELECT wrapped_key FROM listening_key_wraps')
    expect(JSON.stringify(rows.rows)).not.toContain(toBase64Url(rita.pair.privateKey))
    expect(await rita.unlock()).toEqual(rita.pair.privateKey)
  })

  it('overwrites the legacy ciphertext and keeps the report readable only by the key holder', async () => {
    expect(await listening.service.convertLegacy()).toBe(1)
    const { rows } = await pool.query('SELECT content FROM listening_reports WHERE id = $1', [legacy.id])
    expect(rows[0].content).toMatch(/^e2e1\./)
    expect(JSON.stringify(rows)).not.toContain('guardado antes')
    const opened = await rita.read(legacy.id)
    expect(opened.content).toBe('Relato guardado antes das chaves.')
    expect(opened.detail.content).toBe('')
    expect(opened.detail.holders.recipients.map((item) => item.personId)).toEqual([people.recipient])
    expect(
      (await call(renato, 'GET', `/api/listening/reports/${legacy.id}`)).body.sealed.content.envelope,
    ).toBeNull()
    expect(await listening.service.convertLegacy()).toBe(0)
  })

  it('shows the reporter a notice until a recipient unlocks, then the text', async () => {
    const waiting = await follow(legacy.protocol, legacy.key)
    expect(waiting).toContain('ainda está sendo preparada')
    expect(waiting).not.toContain('Relato guardado antes das chaves.')
    expect(await rita.syncGrants()).toBe(1)
    expect(await follow(legacy.protocol, legacy.key)).toContain('Relato guardado antes das chaves.')
    expect(await follow(legacy.protocol, 'WXYZ-2345-6789-KMNP')).not.toContain('Relato guardado')
  })

  it('gives a new recipient the envelopes of older items when an unlocked recipient syncs', async () => {
    await renatoBrowser.register()
    const before = await call(renato, 'GET', `/api/listening/reports/${legacy.id}`)
    expect(before.body.sealed.content.envelope).toBeNull()
    const pending = await call(people.recipient, 'GET', '/api/listening/grants/pending')
    expect(pending.body.grants.map((grant: { target: { id: string } }) => grant.target.id)).toEqual([
      renatoBrowser.keyId,
    ])
    expect(await rita.syncGrants()).toBe(1)
    expect((await renatoBrowser.read(legacy.id)).content).toBe('Relato guardado antes das chaves.')
    expect((await call(people.recipient, 'GET', '/api/listening/grants/pending')).body.grants).toEqual([])
    expect((await call(people.admin, 'GET', '/api/listening/grants/pending')).status).toBe(403)
  })

  it('refuses grants the viewer may not post', async () => {
    const forged = await call(people.recipient, 'POST', '/api/listening/grants', {
      grants: [
        {
          subject: { kind: 'report', id: randomUUID(), field: 'content' },
          target: {
            kind: 'recipient',
            id: renatoBrowser.keyId,
            publicKey: toBase64Url(renatoBrowser.pair.publicKey),
          },
          wrapped: toBase64Url(randomBytes(80)),
        },
      ],
    })
    expect(forged.status).toBe(403)
    expect((await call(people.admin, 'POST', '/api/listening/grants', { grants: [] })).status).toBe(403)
  })

  it('seals a new report and its reporter identity to the readers, the recovery key and the reporter key', async () => {
    const submitted = await listening.service.submit({
      text: 'Relato novo com <b>marcação</b>.',
      excluded: [],
      channel: 'slack',
      reporterId: people.analyst,
    })
    identified = { id: submitted.report.id, protocol: submitted.report.protocol, key: submitted.key }
    const row = (await pool.query('SELECT * FROM listening_reports WHERE id = $1', [identified.id])).rows[0]
    expect(row.content).toMatch(/^e2e1\./)
    expect(row.reporter).toMatch(/^e2e1\./)
    expect(row.identified).toBe(true)
    const reporterPair = await deriveReporterKeyPair(
      { protocol: identified.protocol, key: identified.key },
      cost,
    )
    expect(row.reporter_public_key).toBe(toBase64Url(reporterPair.publicKey))
    const holders = await pool.query(
      'SELECT field, holder_kind FROM listening_envelopes WHERE subject_id = $1 ORDER BY field, holder_kind',
      [identified.id],
    )
    expect(holders.rows).toEqual([
      { field: 'content', holder_kind: 'recipient' },
      { field: 'content', holder_kind: 'recipient' },
      { field: 'content', holder_kind: 'reporter' },
      { field: 'reporter', holder_kind: 'recipient' },
      { field: 'reporter', holder_kind: 'recipient' },
    ])
    const opened = await rita.read(identified.id)
    expect(opened.content).toBe('Relato novo com <b>marcação</b>.')
    expect(opened.reporterId).toBe(people.analyst)
    expect(opened.detail.reporter).toBeNull()
    expect(opened.detail.openings).toContainEqual(
      expect.objectContaining({ person: { id: people.recipient, name: 'Rita' }, allowed: true }),
    )
    expect(await follow(identified.protocol, identified.key)).toContain(
      'Relato novo com &lt;b&gt;marcação&lt;/b&gt;.',
    )
  })

  it('takes the reply sealed in the browser, notices the named reporter and refuses clear text', async () => {
    const clear = await call(people.recipient, 'POST', `/api/listening/reports/${identified.id}/messages`, {
      text: 'Posso conversar?',
    })
    expect(clear.status).toBe(400)
    expect(clear.body).toEqual({ error: 'sealed_required' })
    const replied = await rita.reply(identified.id, 'Podemos conversar amanhã?', people.analyst)
    expect(replied.status).toBe(201)
    expect(replied.body.messages).toHaveLength(1)
    expect(replied.body.messages[0]).toMatchObject({ text: '', author: 'recipient' })
    expect(replied.body.status).toBe('in_review')
    expect(noticesTo('bruna').at(-1)?.text).toBe(
      `Há uma resposta no seu relato *${identified.protocol}*. Para ler, me mande o protocolo e a chave.`,
    )
    const stored = await pool.query('SELECT content FROM listening_messages')
    expect(JSON.stringify(stored.rows)).not.toContain('conversar')
    expect(JSON.stringify((await pool.query('SELECT * FROM agent_actions')).rows)).not.toContain(
      people.analyst,
    )
    expect((await rita.read(identified.id)).messages).toEqual(['Podemos conversar amanhã?'])
    expect(await follow(identified.protocol, identified.key)).toContain('Podemos conversar amanhã?')
    expect((await renatoBrowser.read(identified.id)).messages).toEqual(['Podemos conversar amanhã?'])
  })

  it('refuses a reply that leaves a reader out or repeats an id', async () => {
    const detail = await rita.detail(identified.id)
    const subject = { kind: 'message' as const, id: randomUUID(), field: 'text' }
    const onlyMe = await sealFor('texto', subject, [
      { kind: 'recipient', id: rita.keyId, publicKey: rita.pair.publicKey },
    ])
    const short = await call(people.recipient, 'POST', `/api/listening/reports/${identified.id}/messages`, {
      id: subject.id,
      sealed: onlyMe.ciphertext,
      envelopes: onlyMe.envelopes,
    })
    expect(short.status).toBe(409)
    expect(short.body).toEqual({ error: 'holders_changed' })
    const again = await rita.reply(identified.id, 'Outra mensagem', undefined, detail.messages[0]?.id)
    expect(again.status).toBe(400)
  })

  it('seals a message from the reporter to every reader and shows it to the unlocked browsers', async () => {
    const posted = await form('/public/listening/follow/messages', [
      ['protocol', identified.protocol],
      ['key', identified.key],
      ['text', 'Obrigada, prefiro por escrito.'],
    ])
    expect(posted.status).toBe(200)
    const opened = await rita.read(identified.id)
    expect(opened.messages).toEqual(['Podemos conversar amanhã?', 'Obrigada, prefiro por escrito.'])
    expect(JSON.stringify((await pool.query('SELECT content FROM listening_messages')).rows)).not.toContain(
      'escrito',
    )
    expect(noticesTo('rita').at(-1)?.text).toContain('Chegou uma mensagem nova')
    expect(await follow(identified.protocol, identified.key)).toContain('Obrigada, prefiro por escrito.')
    expect(await rita.syncGrants()).toBe(0)
    expect((await renatoBrowser.read(identified.id)).messages).toEqual([
      'Podemos conversar amanhã?',
      'Obrigada, prefiro por escrito.',
    ])
  })

  it('keeps an excluded recipient out of the report, the grants and the holders', async () => {
    await rosaBrowser.register()
    const submitted = await listening.service.submit({
      text: 'Relato escondido de uma pessoa.',
      excluded: [rosa],
      channel: 'web',
      reporterId: null,
    })
    hidden = { id: submitted.report.id, protocol: submitted.report.protocol, key: submitted.key }
    expect((await call(rosa, 'GET', `/api/listening/reports/${hidden.id}`)).status).toBe(403)
    const detail = await rita.detail(hidden.id)
    expect(detail.holders.recipients.map((item) => item.personId).sort()).toEqual(
      [people.recipient, renato].sort(),
    )
    await rita.syncGrants()
    const envelopes = await pool.query(
      "SELECT holder_id FROM listening_envelopes WHERE subject_id = $1 AND holder_kind = 'recipient'",
      [hidden.id],
    )
    expect(envelopes.rows.map((row) => row.holder_id)).not.toContain(rosaBrowser.keyId)
    expect((await rosaBrowser.read(legacy.id)).content).toBe('Relato guardado antes das chaves.')
    expect((await rita.read(hidden.id)).content).toBe('Relato escondido de uma pessoa.')
    const rosaForged = await call(rosa, 'POST', '/api/listening/grants', {
      grants: [
        {
          subject: { kind: 'report', id: hidden.id, field: 'content' },
          target: {
            kind: 'recipient',
            id: rosaBrowser.keyId,
            publicKey: toBase64Url(rosaBrowser.pair.publicKey),
          },
          wrapped: toBase64Url(randomBytes(80)),
        },
      ],
    })
    expect(rosaForged.status).toBe(403)
    const forbidden = await call(people.recipient, 'POST', '/api/listening/grants', {
      grants: [
        {
          subject: { kind: 'report', id: hidden.id, field: 'content' },
          target: {
            kind: 'recipient',
            id: rosaBrowser.keyId,
            publicKey: toBase64Url(rosaBrowser.pair.publicKey),
          },
          wrapped: toBase64Url(randomBytes(80)),
        },
      ],
    })
    expect(forbidden.status).toBe(403)
  })

  it('lets the people team name a recovery holder who also receives reports, and tells everybody', async () => {
    expect(
      (await call(people.recipient, 'PUT', '/api/listening/recovery/holder', { personId: people.recipient }))
        .status,
    ).toBe(403)
    const set = await call(people.peopleTeam, 'PUT', '/api/listening/recovery/holder', {
      personId: people.recipient,
    })
    expect(set.status).toBe(200)
    expect(set.body).toMatchObject({ holder: { id: people.recipient }, canManage: true, key: null })
    expect(noticesTo('renato').at(-1)?.text).toContain('Rita passou a guardar o código de recuperação')
    expect((await call(people.recipient, 'GET', '/api/listening/recovery')).body).toMatchObject({
      isHolder: true,
      canManage: false,
    })
    expect((await call(renato, 'GET', '/api/listening/recovery')).body).toMatchObject({
      isHolder: false,
      requests: [],
    })
    const notAHolder = await call(renato, 'PUT', '/api/listening/recovery/key', {
      publicKey: toBase64Url(generateKeyPair().publicKey),
    })
    expect(notAHolder.status).toBe(403)
  })

  let recoveryCode = ''
  let recoveryPair: KeyPair

  it('registers the recovery key as a pair apart from the holder recipient key and backfills it', async () => {
    recoveryCode = generateRecoveryCode()
    recoveryPair = deriveRecoveryKeyPair(recoveryCode)
    expect(toBase64Url(recoveryPair.publicKey)).not.toBe(toBase64Url(rita.pair.publicKey))
    const registered = await call(people.recipient, 'PUT', '/api/listening/recovery/key', {
      publicKey: toBase64Url(recoveryPair.publicKey),
    })
    expect(registered.status).toBe(200)
    expect(registered.body.key.publicKey).toBe(toBase64Url(recoveryPair.publicKey))
    expect(noticesTo('renato').at(-1)?.text).toContain(registered.body.key.fingerprint)
    expect(await rita.syncGrants()).toBeGreaterThan(0)
    const holders = await pool.query(
      "SELECT count(*)::int AS n FROM listening_envelopes WHERE holder_kind = 'recovery'",
    )
    const items = await pool.query('SELECT count(*)::int AS n FROM listening_sealed_items')
    expect(holders.rows[0].n).toBe(items.rows[0].n)
    expect(JSON.stringify(notices)).not.toContain(recoveryCode)
  })

  it('restores access after a forgotten PIN through the recovery code and tells every recipient', async () => {
    const lost = new Browser(renato)
    const recoveryHolder = { kind: 'recovery' as const, id: '', privateKey: recoveryPair.privateKey }
    const requested = await call(renato, 'POST', '/api/listening/recovery/requests', {
      keyId: lost.keyId,
      publicKey: toBase64Url(lost.pair.publicKey),
      wrap: await wrapWithPasskey({
        privateKey: lost.pair.privateKey,
        keyId: lost.keyId,
        credentialId: lost.credential,
        prfSalt: lost.prfSalt,
        prfOutput: lost.prf,
        pin: lost.pin,
        cost,
      }),
    })
    expect(requested.status).toBe(201)
    expect(noticesTo('rosa').at(-1)?.text).toContain('Renato pediu a recuperação do acesso')
    const mine = await call(people.recipient, 'GET', '/api/listening/recovery')
    expect(mine.body.requests).toHaveLength(1)
    const requestId = mine.body.requests[0].id
    expect((await call(renato, 'GET', `/api/listening/recovery/requests/${requestId}/material`)).status).toBe(
      403,
    )
    const early = await call(
      people.recipient,
      'POST',
      `/api/listening/recovery/requests/${requestId}/complete`,
    )
    expect(early.status).toBe(409)
    let total = 0
    for (let round = 0; round < 10; round++) {
      const material = await call(
        people.recipient,
        'GET',
        `/api/listening/recovery/requests/${requestId}/material`,
      )
      expect(material.status).toBe(200)
      if (material.body.items.length === 0) break
      const envelopes = await Promise.all(
        material.body.items.map(async (item: { subject: SealSubject; wrapped: string }) => ({
          subject: item.subject,
          wrapped: (
            await rewrapKey(
              item.subject && item.wrapped,
              item.subject,
              { ...recoveryHolder, id: material.body.recoveryKeyId },
              {
                kind: 'recipient',
                id: material.body.request.keyId,
                publicKey: lost.pair.publicKey,
              },
            )
          ).wrapped,
        })),
      )
      const posted = await call(
        people.recipient,
        'POST',
        `/api/listening/recovery/requests/${requestId}/envelopes`,
        { envelopes },
      )
      expect(posted.status).toBe(200)
      total += posted.body.created
    }
    expect(total).toBeGreaterThan(0)
    const done = await call(
      people.recipient,
      'POST',
      `/api/listening/recovery/requests/${requestId}/complete`,
    )
    expect(done.status).toBe(200)
    expect(done.body.key.uses).toBe(1)
    expect(noticesTo('rosa').at(-1)?.text).toContain(
      'O código de recuperação do canal de escuta foi usado por Rita',
    )
    expect(noticesTo('renato').at(-1)?.text).toContain('Renato')
    expect((await call(renato, 'GET', '/api/listening/keys/me')).body.key.id).toBe(lost.keyId)
    expect((await lost.read(legacy.id)).content).toBe('Relato guardado antes das chaves.')
    expect((await lost.read(identified.id)).messages).toHaveLength(2)
    await expect(renatoBrowser.read(identified.id)).rejects.toThrow()
    const old = await pool.query('SELECT count(*)::int AS n FROM listening_envelopes WHERE holder_id = $1', [
      renatoBrowser.keyId,
    ])
    expect(old.rows[0].n).toBe(0)
    expect(
      (await call(people.recipient, 'POST', `/api/listening/recovery/requests/${requestId}/complete`)).status,
    ).toBe(404)
  })

  it('shows the device of a recovery request to the holder and lets only the holder decline it', async () => {
    const other = new Browser(renato)
    const requested = await call(renato, 'POST', '/api/listening/recovery/requests', {
      keyId: other.keyId,
      publicKey: toBase64Url(other.pair.publicKey),
      wrap: await wrapWithPasskey({
        privateKey: other.pair.privateKey,
        keyId: other.keyId,
        credentialId: other.credential,
        prfSalt: other.prfSalt,
        prfOutput: other.prf,
        pin: other.pin,
        cost,
      }),
      device: 'Chrome no macOS',
    })
    expect(requested.status).toBe(201)
    const mine = await call(people.recipient, 'GET', '/api/listening/recovery')
    expect(mine.body.requests).toHaveLength(1)
    expect(mine.body.requests[0].device).toBe('Chrome no macOS')
    const requestId = mine.body.requests[0].id
    expect((await call(rosa, 'DELETE', `/api/listening/recovery/requests/${requestId}`)).status).toBe(403)
    const declined = await call(people.recipient, 'DELETE', `/api/listening/recovery/requests/${requestId}`)
    expect(declined.status).toBe(200)
    expect(declined.body.requests).toEqual([])
    expect(noticesTo('renato').at(-1)?.text).toContain('recusou o seu pedido')
    expect((await call(renato, 'GET', '/api/listening/keys/me')).body.request).toBeNull()
  })

  it('retires the recovery key and its envelopes when the holder changes', async () => {
    const swap = await call(people.peopleTeam, 'PUT', '/api/listening/recovery/holder', {
      personId: people.peopleTeam,
    })
    expect(swap.status).toBe(200)
    expect(swap.body.key).toBeNull()
    const left = await pool.query(
      "SELECT count(*)::int AS n FROM listening_envelopes WHERE holder_kind = 'recovery'",
    )
    expect(left.rows[0].n).toBe(0)
    expect(noticesTo('rita').at(-1)?.text).toContain('Lia passou a guardar o código de recuperação')
    const fresh = deriveRecoveryKeyPair(generateRecoveryCode())
    const registered = await call(people.peopleTeam, 'PUT', '/api/listening/recovery/key', {
      publicKey: toBase64Url(fresh.publicKey),
    })
    expect(registered.status).toBe(200)
    expect(
      (
        await call(people.recipient, 'PUT', '/api/listening/recovery/key', {
          publicKey: toBase64Url(fresh.publicKey),
        })
      ).status,
    ).toBe(403)
    expect(await rita.syncGrants()).toBeGreaterThan(0)
  })

  it('adds and removes unlock ways but never the last one', async () => {
    const phrase = await wrapWithPasskey({
      privateKey: rita.pair.privateKey,
      keyId: rita.keyId,
      credentialId: toBase64Url(randomBytes(16)),
      prfSalt: toBase64Url(randomBytes(32)),
      prfOutput: randomBytes(32),
      pin: '999888',
      cost,
    })
    const added = await call(people.recipient, 'POST', '/api/listening/keys/me/wraps', { wrap: phrase })
    expect(added.status).toBe(201)
    expect(added.body.key.wraps).toHaveLength(2)
    expect(
      (await call(people.recipient, 'POST', '/api/listening/keys/me/wraps', { wrap: phrase })).status,
    ).toBe(409)
    const [first, second] = added.body.key.wraps
    expect(
      (await call(people.recipient, 'DELETE', `/api/listening/keys/me/wraps/${first.id}`)).body.key.wraps,
    ).toHaveLength(1)
    expect((await call(people.recipient, 'DELETE', `/api/listening/keys/me/wraps/${second.id}`)).status).toBe(
      409,
    )
    expect(
      (await call(people.recipient, 'DELETE', `/api/listening/keys/me/wraps/${randomUUID()}`)).status,
    ).toBe(404)
  })

  it('tells everybody when a key is replaced and drops the old envelopes', async () => {
    const replaced = new Browser(rosa)
    expect((await replaced.register()).status).toBe(409)
    const swap = await replaced.register(true)
    expect(swap.status).toBe(200)
    expect(noticesTo('rita').at(-1)?.text).toContain('Rosa trocou a chave de leitura')
    expect((await rosaBrowser.read(legacy.id)).content).toBeNull()
    expect(await rita.syncGrants()).toBeGreaterThan(0)
    expect((await replaced.read(legacy.id)).content).toBe('Relato guardado antes das chaves.')
  })

  it('deletes the key and the envelopes of a recipient who stops receiving', async () => {
    await call(people.peopleTeam, 'DELETE', `/api/listening/recipients/${rosa}`)
    const rows = await pool.query('SELECT 1 FROM listening_recipient_keys WHERE person_id = $1', [rosa])
    expect(rows.rowCount).toBe(0)
    expect((await call(rosa, 'GET', '/api/listening/keys/me')).status).toBe(403)
  })

  it('converts a report and a reply that the server sealed because nobody who could read had a key', async () => {
    await call(people.peopleTeam, 'PUT', `/api/listening/recipients/${rui}`)
    const submitted = await listening.service.submit({
      text: 'Relato guardado só com a chave do servidor.',
      excluded: [people.recipient, renato],
      channel: 'web',
      reporterId: null,
    })
    expect(submitted.report.content).toMatch(/^enx1\./)
    const ruiBrowser = new Browser(rui)
    const replied = await call(rui, 'POST', `/api/listening/reports/${submitted.report.id}/messages`, {
      text: 'Resposta guardada só com a chave do servidor.',
    })
    expect(replied.status).toBe(201)
    expect(replied.body.messages[0].text).toBe('Resposta guardada só com a chave do servidor.')
    await ruiBrowser.register()
    const clear = await call(rui, 'POST', `/api/listening/reports/${submitted.report.id}/messages`, {
      text: 'outra',
    })
    expect(clear.status).toBe(400)
    expect(await listening.service.convertLegacy()).toBe(2)
    const stored = await pool.query('SELECT content FROM listening_messages WHERE report_id = $1', [
      submitted.report.id,
    ])
    expect(stored.rows[0].content).toMatch(/^e2e1\./)
    const opened = await ruiBrowser.read(submitted.report.id)
    expect(opened.content).toBe('Relato guardado só com a chave do servidor.')
    expect(opened.messages).toEqual(['Resposta guardada só com a chave do servidor.'])
    expect(
      (await call(people.recipient, 'GET', `/api/listening/reports/${submitted.report.id}`)).status,
    ).toBe(403)
    expect((await call(rui, 'GET', '/api/listening/recipients')).body.recipients).toContainEqual(
      expect.objectContaining({ name: 'Rui', key: { fingerprint: expect.stringMatching(/^[0-9a-f-]+$/) } }),
    )
  })

  it('seals a compliance case to the recipients with keys, leaves out participants and serves it to the readers', async () => {
    const puts: { key: string; body: string }[] = []
    const s3 = {
      async send(command: unknown) {
        if (!(command instanceof PutObjectCommand)) throw new Error('only PutObject is allowed')
        puts.push({ key: command.input.Key as string, body: command.input.Body as string })
        return {}
      },
    }
    const vault = createComplianceVault({
      config: { keyId: '', bucket: 'bucket', recipients: [] },
      s3,
      endToEnd: { holders: (participants) => listening.keys.caseHolders(participants) },
    })
    const store = new ComplianceStore(pool)
    const blind = (field: string, value: string) =>
      createHash('sha256').update(`${field}|${value}`).digest('base64url')
    const evidence = {
      source: 'recorder',
      externalId: 'meeting-1',
      heldOn: '2027-03-05',
      participants: ['Renato@example.com', 'ana@example.com'],
      conduct: [30],
      findings: [
        {
          at: 30,
          speaker: 'renato@example.com',
          target: 'ana@example.com',
          category: 'humiliation',
          quote: 'Texto inventado',
          reason: 'Motivo inventado do caso.',
        },
      ],
      transcript: 'Texto inventado do caso.',
    }
    expect(await sealCaseOnce({ vault, store }, blind, evidence)).toMatchObject({
      endToEnd: true,
      findingsEndToEnd: true,
    })
    expect(await sealCaseOnce({ vault, store }, blind, evidence)).toBeNull()
    expect(puts).toHaveLength(1)
    const object = JSON.parse(puts[0]?.body as string)
    expect(object).toMatchObject({ version: 2, suite: 'HPKE-Base-X25519-HKDF-SHA256-AES-256-GCM' })
    expect(puts[0]?.body).not.toContain('Texto inventado')
    expect(object.envelopes.map((item: { holderKind: string }) => item.holderKind).sort()).toEqual([
      'recipient',
      'recipient',
      'recovery',
    ])
    const caseId = object.id as string
    const list = await call(people.recipient, 'GET', '/api/listening/cases')
    expect(list.body).toEqual([{ id: caseId, openedOn: '2027-03-05', source: 'recorder' }])
    expect((await call(renato, 'GET', '/api/listening/cases')).body).toEqual([])
    expect((await call(renato, 'GET', `/api/listening/cases/${caseId}`)).status).toBe(404)
    expect((await call(people.admin, 'GET', '/api/listening/cases')).status).toBe(403)
    const opened = await call(people.recipient, 'GET', `/api/listening/cases/${caseId}`)
    expect(opened.status).toBe(200)
    const text = await openFor(
      opened.body.ciphertext,
      opened.body.envelope,
      opened.body.subject,
      rita.me,
      rita.pair.privateKey,
    )
    expect(JSON.parse(text)).toMatchObject({ transcript: 'Texto inventado do caso.', conduct: [30] })
    const findingsCiphertext = (await store.findings([caseId])).get(caseId) as string
    const findingsEnvelope = (await listening.keys.caseFindingsEnvelopes([caseId], rita.me.id)).get(caseId)
    const findingsText = await openFor(
      findingsCiphertext,
      findingsEnvelope as string,
      { kind: 'case', id: caseId, field: 'findings' },
      rita.me,
      rita.pair.privateKey,
    )
    expect(JSON.parse(findingsText)).toEqual({
      findings: [
        {
          at: 30,
          speakerId: null,
          category: 'humiliation',
          quote: 'Texto inventado',
          reason: 'Motivo inventado do caso.',
        },
      ],
    })
    expect(findingsText).not.toContain('Texto inventado do caso')
    const audit = await pool.query("SELECT viewer_id FROM read_audit WHERE subject_kind = 'case'")
    expect(audit.rows).toEqual([{ viewer_id: people.recipient }])
    const columns = await pool.query('SELECT * FROM compliance_cases')
    expect(JSON.stringify(columns.rows)).not.toContain('meeting-1')
    expect(JSON.stringify(columns.rows)).not.toContain('renato@example.com')
    const stillPending = await call(renato, 'GET', '/api/listening/grants/pending')
    expect(
      stillPending.body.grants.filter((grant: { subject: SealSubject }) => grant.subject.kind === 'case'),
    ).toEqual([])
    await rita.syncGrants()
    const caseHolders = await pool.query(
      "SELECT holder_id FROM listening_envelopes WHERE subject_kind = 'case'",
    )
    const renatoKey = (await call(renato, 'GET', '/api/listening/keys/me')).body.key.id
    expect(caseHolders.rows.map((row) => row.holder_id)).not.toContain(renatoKey)
    expect((await call(renato, 'GET', `/api/listening/cases/${caseId}`)).status).toBe(404)
  })

  describe('the conduct context of a report', () => {
    const quote = 'vou acabar com você'
    const reason = 'Ameaça direta durante a reunião.'
    const puts: string[] = []
    let conversations: ReturnType<typeof createConversationsModule>
    const ingest = (
      externalId: string,
      speaker: string,
      link: string,
      startedAt = '2027-03-05T14:00:00Z',
    ) => {
      gateway.answer('conversations_judge_conduct', {
        findings: [{ at: 95, speaker, target: 'ana@example.com', category: 'threat', quote, reason }],
      })
      return conversations.service.ingest({
        source: 'recorder',
        externalId,
        startedAt,
        minutes: 20,
        link,
        participants: [speaker, 'ana@example.com'],
        transcript: `[01:35] ${speaker}: ${quote}`,
      })
    }
    const gateway = createFakeGateway({
      conversations_read_meeting: { resultsMeeting: false, criteria: [], feedbacks: [], agreements: [] },
      conversations_read_climate: { sentiment: 3, themes: [] },
      conversations_judge_conduct: { findings: [] },
    })
    const search = (as: string, reportId = identified.id) =>
      call(as, 'POST', `/api/listening/reports/${reportId}/context`)
    const involve = (as: string, personId: string, reportId = identified.id) =>
      call(as, 'PUT', `/api/listening/reports/${reportId}/people/${personId}`)
    type Context = {
      searchedAt: string
      searchedBy: { id: string } | null
      days: number
      results: {
        person: { id: string }
        findings: {
          id: string
          kind: string
          heldAt: string
          atSecond: number | null
          link: string | null
          sealed: { subject: SealSubject; ciphertext: string; keyId: string | null; envelope: string | null }
        }[]
      }[]
    }
    const read = async (browser: Browser, finding: Context['results'][number]['findings'][number]) =>
      JSON.parse(
        await openFor(
          finding.sealed.ciphertext,
          finding.sealed.envelope as string,
          finding.sealed.subject,
          browser.me,
          browser.pair.privateKey,
        ),
      ) as {
        findings: { at: number; speakerId: string | null; category: string; quote: string; reason: string }[]
      }

    beforeAll(() => {
      conversations = createConversationsModule({
        pool,
        core: coreStore,
        vault: fieldVault,
        gateway,
        conductJudge: true,
        compliance: createComplianceVault({
          config: { keyId: '', bucket: 'bucket', recipients: [] },
          s3: {
            async send(command: unknown) {
              if (command instanceof PutObjectCommand) puts.push(command.input.Body as string)
              return {}
            },
          },
          endToEnd: { holders: (participants) => listening.keys.caseHolders(participants) },
        }),
        timeZone: 'America/Sao_Paulo',
      })
    })

    it('keeps the finding sealed to the readers, tied to the speaker, with nothing readable on the server', async () => {
      const first = await ingest('ctx-bruna', 'bruna@example.com', 'https://recorder.example.org/m/9')
      expect(first.status).toBe('stored')
      expect(
        (await ingest('ctx-renato', 'renato@example.com', 'https://recorder.example.org/m/10')).status,
      ).toBe('stored')
      expect(puts).toHaveLength(2)
      for (const body of puts) expect(body).not.toContain('ameaça')
      const rows = await pool.query(
        'SELECT speaker_person_id, kind, at_second, link FROM conduct_findings ORDER BY link DESC',
      )
      expect(rows.rows).toEqual([
        {
          speaker_person_id: people.analyst,
          kind: 'meeting',
          at_second: 95,
          link: 'https://recorder.example.org/m/9',
        },
        {
          speaker_person_id: renato,
          kind: 'meeting',
          at_second: 95,
          link: 'https://recorder.example.org/m/10',
        },
      ])
      const stored = await pool.query('SELECT * FROM conduct_findings')
      expect(JSON.stringify(stored.rows)).not.toContain(quote)
    })

    it('shows no conduct alert, list or notice anywhere', async () => {
      const notified = notices.length
      expect(notices).toHaveLength(notified)
    })

    it('lets a recipient add the people a report involves and keeps the link', async () => {
      expect((await call(people.recipient, 'GET', '/api/listening/people')).status).toBe(200)
      expect((await call(people.analyst, 'GET', '/api/listening/people')).status).toBe(403)
      const added = await involve(people.recipient, people.analyst)
      expect(added.status).toBe(200)
      expect(added.body.involved).toEqual([{ id: people.analyst, name: 'Bruna' }])
      await involve(people.recipient, renato)
      await involve(people.recipient, rui)
      expect((await involve(people.recipient, people.analyst)).body.involved).toHaveLength(3)
      expect((await involve(people.recipient, randomUUID())).status).toBe(404)
      expect((await involve(people.analyst, rui)).status).toBe(403)
      const detail = await rita.detail(identified.id)
      expect(
        (detail as unknown as { involved: { id: string }[] }).involved.map((item) => item.id).sort(),
      ).toEqual([people.analyst, renato, rui].sort())
    })

    it('returns, for each involved person, only the findings where they are the speaker, sealed to the viewer', async () => {
      const found = await search(people.recipient)
      expect(found.status).toBe(200)
      const context = found.body as Context
      expect(context.days).toBe(90)
      expect(context.searchedBy).toEqual({ id: people.recipient, name: 'Rita' })
      const byPerson = new Map(context.results.map((result) => [result.person.id, result.findings]))
      expect([...byPerson.keys()].sort()).toEqual([people.analyst, renato, rui].sort())
      expect(byPerson.get(people.analyst)).toHaveLength(1)
      expect(byPerson.get(renato)).toHaveLength(1)
      expect(byPerson.get(rui)).toEqual([])
      const [finding] = byPerson.get(people.analyst) ?? []
      expect(finding).toMatchObject({
        kind: 'meeting',
        atSecond: 95,
        link: 'https://recorder.example.org/m/9',
      })
      expect(JSON.stringify(finding)).not.toContain(quote)
      expect(JSON.stringify(finding)).not.toContain('threat')
      const opened = await read(rita, finding as NonNullable<typeof finding>)
      expect(opened.findings).toEqual([
        { at: 95, speakerId: people.analyst, category: 'threat', quote, reason },
      ])
    })

    it('records one entry per searched person in the access history of the report', async () => {
      const before = (await rita.detail(identified.id)).openings.length
      await search(people.recipient)
      const detail = (await rita.detail(identified.id)) as unknown as {
        openings: {
          person: { id: string } | null
          about: { id: string } | null
          purpose: string
          at: string
        }[]
      }
      const searches = detail.openings.filter((opening) => opening.purpose === 'listening_context')
      expect(detail.openings.length).toBeGreaterThan(before)
      expect(
        searches.filter((opening) => opening.person?.id === people.recipient).length,
      ).toBeGreaterThanOrEqual(6)
      expect(
        searches
          .slice(0, 3)
          .map((opening) => opening.about?.id)
          .sort(),
      ).toEqual([people.analyst, renato, rui].sort())
      expect(searches.every((opening) => opening.person?.id === people.recipient)).toBe(true)
    })

    it('never shows an involved recipient the findings about themselves nor those of conversations they were in', async () => {
      const asRenato = await search(renato)
      expect(asRenato.status).toBe(200)
      const byPerson = new Map(
        (asRenato.body as Context).results.map((result) => [result.person.id, result.findings]),
      )
      expect(byPerson.get(renato)).toEqual([])
      expect(byPerson.get(people.analyst)).toHaveLength(1)
      const [finding] = byPerson.get(people.analyst) ?? []
      expect((finding as NonNullable<typeof finding>).sealed.envelope).toEqual(expect.any(String))
    })

    it('refuses the search to a recipient left out of the report and to who is not a recipient', async () => {
      expect((await search(people.analyst)).status).toBe(403)
      expect(
        (await call(people.analyst, 'DELETE', `/api/listening/reports/${identified.id}/people/${rui}`))
          .status,
      ).toBe(403)
      const excluded = await listening.service.submit({
        text: 'Relato que deixa Rita de fora.',
        excluded: [people.recipient],
        channel: 'web',
        reporterId: null,
      })
      expect((await search(people.recipient, excluded.report.id)).status).toBe(403)
      expect((await involve(people.recipient, rui, excluded.report.id)).status).toBe(403)
      const denied = await pool.query(
        "SELECT 1 FROM read_audit WHERE subject_id = $1 AND purpose = 'listening_context' AND allowed = false",
        [excluded.report.id],
      )
      expect(denied.rowCount).toBe(1)
    })

    it('answers a report with nobody involved as not ready', async () => {
      const empty = await listening.service.submit({
        text: 'Relato sem ninguém apontado.',
        excluded: [],
        channel: 'web',
        reporterId: null,
      })
      expect((await search(people.recipient, empty.report.id)).status).toBe(409)
    })

    it('stops at 90 days and never reaches before the cutoff', async () => {
      const at = async (now: string) => {
        const module = createListeningModule({
          pool,
          core: coreStore,
          vault: fieldVault,
          roles: sessions,
          baseUrl: config.baseUrl,
          now: () => new Date(now),
          reporterCost: cost,
        })
        const context = await module.service.searchContext(
          { personId: people.recipient, roles: ['listening_recipient'] },
          identified.id,
        )
        return context.results.find((result) => result.person.id === people.analyst)?.findings.length
      }
      expect(await at('2027-06-01T12:00:00Z')).toBe(1)
      expect(await at('2027-06-10T12:00:00Z')).toBe(0)
      await pool.query("UPDATE conduct_findings SET held_at = '2026-12-17T20:00:00Z'")
      expect(await at('2026-12-20T12:00:00Z')).toBe(0)
      await pool.query("UPDATE conduct_findings SET held_at = '2026-12-18T04:00:00Z'")
      expect(await at('2026-12-20T12:00:00Z')).toBe(1)
    })

    it('leaves out a finding whose case was discarded', async () => {
      await pool.query('UPDATE compliance_cases SET discarded_at = now()')
      const found = await search(people.recipient)
      for (const result of (found.body as Context).results) expect(result.findings).toEqual([])
    })

    it('removes a person from the report', async () => {
      const removed = await call(
        people.recipient,
        'DELETE',
        `/api/listening/reports/${identified.id}/people/${rui}`,
      )
      expect(removed.status).toBe(200)
      expect(removed.body.involved.map((item: { id: string }) => item.id).sort()).toEqual(
        [people.analyst, renato].sort(),
      )
    })
  })

  it('falls back to the server key for a case when no recipient has a key', async () => {
    const vault = createComplianceVault({
      config: { keyId: '', bucket: 'bucket', recipients: [] },
      s3: { send: async () => ({}) },
      endToEnd: { holders: async () => null },
    })
    expect(
      await vault.seal({
        source: 'recorder',
        externalId: 'm',
        heldOn: '2027-03-05',
        participants: [],
        conduct: [],
        transcript: 't',
      }),
    ).toBeNull()
  })
})
