import { createHash, randomUUID } from 'node:crypto'
import { Readable } from 'node:stream'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { SessionStore } from '../auth/sessions.js'
import type { Config } from '../config.js'
import { people } from '../core/fixtures.js'
import { CoreStore } from '../core/store.js'
import type { Person } from '../core/types.js'
import type { Pool } from '../db/pool.js'
import { openTestDatabase, testDatabaseUrl } from '../db/test-database.js'
import {
  audioSubject,
  channelSubject,
  deriveRecoveryKeyPair,
  fromBase64Url,
  generateKeyPair,
  generateRecoveryCode,
  type HolderKey,
  type KeyPair,
  MAX_AUDIO_BYTES,
  openAudio,
  openAudioContentKey,
  openContent,
  randomBytes,
  rewrapKey,
  type SealSubject,
  sealAudio,
  sealFor,
  toBase64Url,
  unwrapContentKey,
  wrapContentKey,
  wrapWithPasskey,
} from '../e2e/index.js'
import { E2eStore } from '../listening/e2e-store.js'
import { createListeningModule, type ListeningModule } from '../listening/index.js'
import { createTestVault } from '../security/testing.js'
import { createApp } from '../server/app.js'
import { ComplianceAudio } from './audio.js'
import type { AudioObjects } from './audio-objects.js'
import { ComplianceAudioStore } from './audio-store.js'
import { sealCaseOnce } from './case.js'
import { ComplianceStore } from './store.js'
import { createComplianceVault } from './vault.js'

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

const token = 't'.repeat(40)
const cost = { m: 8 * 1024, t: 1, p: 1 }
const renato = '00000000-0000-4000-8000-0000000000c1'
const rosa = '00000000-0000-4000-8000-0000000000c2'
const rui = '00000000-0000-4000-8000-0000000000c3'
const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString('hex')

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

type Stored = { body: Buffer; size: number; sha256: string | null }

const fakeObjects = () => {
  const stored = new Map<string, Stored>()
  const presigned: { key: string; size: number; sha256: string; expiresIn: number }[] = []
  const removed: string[] = []
  const objects: AudioObjects = {
    async presignPut(key, upload) {
      presigned.push({ key, ...upload })
      return `https://bucket.example.com/${key}?signature=fake`
    },
    async head(key) {
      const found = stored.get(key)
      return found ? { size: found.size, sha256: found.sha256 } : null
    },
    async get(key) {
      const found = stored.get(key)
      if (!found) throw new Error('missing object')
      return Readable.from([found.body])
    },
    async remove(key) {
      removed.push(key)
      stored.delete(key)
    },
  }
  return {
    objects,
    stored,
    presigned,
    removed,
    put(key: string, body: Buffer, sha256: string | null = createHash('sha256').update(body).digest('hex')) {
      stored.set(key, { body, size: body.length, sha256 })
    },
  }
}

describe.skipIf(!testDatabaseUrl)('the audio of a compliance case sealed to the channel key', () => {
  let pool: Pool
  let close: () => Promise<void>
  let app: ReturnType<typeof createApp>
  let listening: ListeningModule
  let sessions: SessionStore
  let blind: (field: string, value: string) => string
  const s3 = fakeObjects()
  const known = new Set<string>()
  const caseId = { value: '' }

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

  const hook = async (method: string, path: string, body?: unknown, auth: string | null = token) => {
    const response = await app.request(`/hooks/compliance/audio${path}`, {
      method,
      headers: {
        ...(auth ? { authorization: `Bearer ${auth}` } : {}),
        'content-type': 'application/json',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    return { status: response.status, body: await response.json() }
  }

  class Browser {
    keyId = randomUUID()
    pair: KeyPair = generateKeyPair()
    constructor(readonly personId: string) {}

    get me() {
      return { kind: 'recipient' as const, id: this.keyId, privateKey: this.pair.privateKey }
    }

    async register() {
      const wrap = await wrapWithPasskey({
        privateKey: this.pair.privateKey,
        keyId: this.keyId,
        credentialId: toBase64Url(randomBytes(16)),
        prfSalt: toBase64Url(randomBytes(32)),
        prfOutput: randomBytes(32),
        pin: '482913',
        cost,
      })
      return call(this.personId, 'PUT', '/api/listening/keys/me', {
        keyId: this.keyId,
        publicKey: toBase64Url(this.pair.publicKey),
        wrap,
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
                  publicKey: fromBase64Url(grant.target.publicKey),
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

    async createChannelKey(): Promise<{ keyId: string; pair: KeyPair; status: number; body: unknown }> {
      const status = await call(this.personId, 'GET', '/api/listening/channel-key')
      const keyId = randomUUID()
      const pair = generateKeyPair()
      const holders: HolderKey[] = [
        ...status.body.holders.recipients.map((item: { keyId: string; publicKey: string }) => ({
          kind: 'recipient' as const,
          id: item.keyId,
          publicKey: fromBase64Url(item.publicKey),
        })),
        ...(status.body.holders.recovery
          ? [
              {
                kind: 'recovery' as const,
                id: status.body.holders.recovery.id,
                publicKey: fromBase64Url(status.body.holders.recovery.publicKey),
              },
            ]
          : []),
      ]
      const sealed = await sealFor(pair.privateKey, channelSubject(keyId), holders)
      const registered = await call(this.personId, 'PUT', '/api/listening/channel-key', {
        keyId,
        publicKey: toBase64Url(pair.publicKey),
        ciphertext: sealed.ciphertext,
        envelopes: sealed.envelopes,
      })
      return { keyId, pair, status: registered.status, body: registered.body }
    }

    async channelPrivateKey(): Promise<Uint8Array> {
      const status = await call(this.personId, 'GET', '/api/listening/channel-key')
      const key = status.body.key
      const contentKey = await unwrapContentKey(key.envelope, key.subject, this.me, this.pair.privateKey)
      return openContent(key.ciphertext, contentKey, key.subject)
    }

    async openAudio(id: string): Promise<Buffer | null> {
      const detail = await call(this.personId, 'GET', `/api/listening/cases/${id}/audio`)
      if (detail.status !== 200) return null
      const body = detail.body
      let contentKey: Uint8Array
      if (body.envelope) {
        contentKey = await unwrapContentKey(body.envelope, body.subject, this.me, this.pair.privateKey)
      } else {
        const channelKey = await unwrapContentKey(
          body.channel.envelope,
          body.channel.subject,
          this.me,
          this.pair.privateKey,
        )
        const channelPrivate = await openContent(body.channel.ciphertext, channelKey, body.channel.subject)
        contentKey = await openAudioContentKey(body.channel.audioEnvelope, body.audioId, {
          keyId: body.channel.id,
          privateKey: channelPrivate,
        })
        const envelopes = await Promise.all(
          [
            ...body.holders.recipients.map((item: { keyId: string; publicKey: string }) => ({
              kind: 'recipient' as const,
              id: item.keyId,
              publicKey: item.publicKey,
            })),
            ...(body.holders.recovery
              ? [
                  {
                    kind: 'recovery' as const,
                    id: body.holders.recovery.id,
                    publicKey: body.holders.recovery.publicKey,
                  },
                ]
              : []),
          ].map(async (target) => ({
            target,
            wrapped: await wrapContentKey(contentKey, body.subject, {
              kind: target.kind,
              id: target.id,
              publicKey: fromBase64Url(target.publicKey),
            }),
          })),
        )
        const shared = await call(this.personId, 'POST', `/api/listening/cases/${id}/audio/envelopes`, {
          envelopes,
        })
        expect(shared.status).toBe(200)
      }
      const response = await app.request(`/api/listening/cases/${id}/audio/ciphertext`, {
        headers: { cookie: `colmeia_session=${(await sessions.create(this.personId)).token}` },
      })
      expect(response.status).toBe(200)
      const bytes = new Uint8Array(await response.arrayBuffer())
      return Buffer.from(await openAudio(bytes, contentKey, body.audioId))
    }
  }

  const rita = new Browser(people.recipient)
  const renatoBrowser = new Browser(renato)
  const rosaBrowser = new Browser(rosa)
  const ruiBrowser = new Browser(rui)
  let recoveryPair: KeyPair
  let channel: { keyId: string; pair: KeyPair }
  const pcm = Buffer.from(randomBytes(4096))

  const startBody = async (over: Record<string, unknown> = {}) => {
    const audioId = randomUUID()
    const sealed = await sealAudio(pcm, audioId, { keyId: channel.keyId, publicKey: channel.pair.publicKey })
    return {
      sealed,
      body: {
        source: 'recorder',
        externalId: 'meeting-1',
        audioId,
        keyId: channel.keyId,
        envelope: sealed.envelope,
        byteSize: sealed.ciphertext.length,
        sha256: hex(createHash('sha256').update(sealed.ciphertext).digest()),
        contentType: 'audio/mpeg',
        ...over,
      },
    }
  }

  const sealCase = async (externalId: string, participants: string[]) => {
    known.add(`recorder:${externalId}`)
    const vault = createComplianceVault({
      config: { keyId: '', bucket: 'bucket', recipients: [] },
      s3: { send: async () => ({}) },
      endToEnd: { holders: (list) => listening.keys.caseHolders(list) },
    })
    const store = new ComplianceStore(pool)
    await sealCaseOnce({ vault, store }, blind, {
      source: 'recorder',
      externalId,
      heldOn: '2027-03-05',
      participants,
      conduct: [30],
      transcript: 'Texto inventado do caso.',
    })
    const { rows } = await pool.query('SELECT id FROM compliance_cases ORDER BY created_at DESC LIMIT 1')
    return rows[0].id as string
  }

  beforeAll(async () => {
    const db = await openTestDatabase()
    pool = db.pool
    close = db.close
    const vault = await createTestVault(pool)
    blind = (field, value) => vault.index(field, value)
    const core = new CoreStore(pool, vault)
    sessions = new SessionStore(pool)
    await core.upsertPerson(person(people.ceo, 'Ana', null))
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
      slack: null,
      baseUrl: config.baseUrl,
      reporterCost: cost,
      audio: {
        objects: s3.objects,
        token,
        keepAudio: true,
        meetingKnown: async (source, externalId) => known.has(`${source}:${externalId}`),
      },
    })
    app = createApp({ config, core, sessions, listening })
    for (const id of [people.recipient, renato, rosa])
      await call(people.peopleTeam, 'PUT', `/api/listening/recipients/${id}`)
    await rita.register()
    await renatoBrowser.register()
    await rosaBrowser.register()
  })

  afterAll(async () => {
    await close()
  })

  it('answers 404 on the public key and refuses to create it while there is no recovery key', async () => {
    expect((await hook('GET', '/key')).status).toBe(404)
    expect((await hook('GET', '/key')).body).toEqual({ error: 'no_channel_key' })
    const status = await call(people.recipient, 'GET', '/api/listening/channel-key')
    expect(status.body).toMatchObject({ key: null, holders: { recovery: null } })
    expect(status.body.holders.recipients).toHaveLength(3)
    const refused = await rita.createChannelKey()
    expect(refused.status).toBe(409)
    expect((await call(people.admin, 'GET', '/api/listening/channel-key')).status).toBe(403)
    await call(people.peopleTeam, 'PUT', '/api/listening/recovery/holder', { personId: people.recipient })
    const code = generateRecoveryCode()
    recoveryPair = deriveRecoveryKeyPair(code)
    await call(people.recipient, 'PUT', '/api/listening/recovery/key', {
      publicKey: toBase64Url(recoveryPair.publicKey),
    })
  })

  it('creates one channel key sealed to every recipient and to the recovery key, and refuses a second', async () => {
    const forged = await call(renato, 'PUT', '/api/listening/channel-key', {
      keyId: randomUUID(),
      publicKey: toBase64Url(generateKeyPair().publicKey),
      ciphertext: `e2e1.${'A'.repeat(80)}`,
      envelopes: [
        { holderKind: 'recipient', holderId: renatoBrowser.keyId, wrapped: toBase64Url(randomBytes(80)) },
        { holderKind: 'recipient', holderId: randomUUID(), wrapped: toBase64Url(randomBytes(80)) },
      ],
    })
    expect(forged.status).toBe(400)
    const withoutRecovery = await call(renato, 'PUT', '/api/listening/channel-key', {
      keyId: randomUUID(),
      publicKey: toBase64Url(generateKeyPair().publicKey),
      ciphertext: `e2e1.${'A'.repeat(80)}`,
      envelopes: [
        { holderKind: 'recipient', holderId: renatoBrowser.keyId, wrapped: toBase64Url(randomBytes(80)) },
        { holderKind: 'recipient', holderId: rosaBrowser.keyId, wrapped: toBase64Url(randomBytes(80)) },
      ],
    })
    expect(withoutRecovery.status).toBe(400)
    const [first, second] = await Promise.all([rita.createChannelKey(), renatoBrowser.createChannelKey()])
    expect([first.status, second.status].sort()).toEqual([201, 409])
    const winner = first.status === 201 ? first : second
    channel = { keyId: winner.keyId, pair: winner.pair }
    const stored = await pool.query('SELECT id FROM listening_channel_key')
    expect(stored.rows).toEqual([{ id: channel.keyId }])
    const holders = await pool.query(
      "SELECT holder_kind, count(*)::int AS n FROM listening_envelopes WHERE subject_kind = 'channel' GROUP BY holder_kind ORDER BY holder_kind",
    )
    expect(holders.rows).toEqual([
      { holder_kind: 'recipient', n: 3 },
      { holder_kind: 'recovery', n: 1 },
    ])
    for (const browser of [rita, renatoBrowser, rosaBrowser])
      expect(Buffer.from(await browser.channelPrivateKey())).toEqual(Buffer.from(channel.pair.privateKey))
    const again = await call(
      winner === first ? people.recipient : renato,
      'PUT',
      '/api/listening/channel-key',
      {
        keyId: channel.keyId,
        publicKey: toBase64Url(channel.pair.publicKey),
        ciphertext: (await call(people.recipient, 'GET', '/api/listening/channel-key')).body.key.ciphertext,
        envelopes: [
          { holderKind: 'recipient', holderId: rita.keyId, wrapped: toBase64Url(randomBytes(80)) },
          {
            holderKind: 'recovery',
            holderId: (await pool.query('SELECT id FROM listening_recovery_keys WHERE retired_at IS NULL'))
              .rows[0].id,
            wrapped: toBase64Url(randomBytes(80)),
          },
        ],
      },
    )
    expect(again.status).toBe(201)
    expect((await call(people.recipient, 'GET', '/api/listening/channel-key')).body.holders).toBeNull()
  })

  it('gives the public key and the suite to the recorder with its bearer token only', async () => {
    expect((await hook('GET', '/key', undefined, null)).status).toBe(401)
    expect((await hook('GET', '/key', undefined, 'x'.repeat(40))).status).toBe(401)
    const key = await hook('GET', '/key')
    expect(key.status).toBe(200)
    expect(key.body).toMatchObject({
      keyId: channel.keyId,
      publicKey: toBase64Url(channel.pair.publicKey),
      suite: { id: 'HPKE-Base-X25519-HKDF-SHA256-AES-256-GCM', info: expect.stringContaining('channel') },
    })
    expect(JSON.stringify(key.body)).not.toContain(toBase64Url(channel.pair.privateKey))
  })

  it('refuses an upload for a meeting that is unknown, not kept, or sealed to another key', async () => {
    caseId.value = await sealCase('meeting-1', ['Renato@example.com', 'ana@example.com'])
    known.add('recorder:chat-only')
    const unauthorized = await hook('POST', '/uploads', (await startBody()).body, null)
    expect(unauthorized.status).toBe(401)
    const unknown = await hook('POST', '/uploads', (await startBody({ externalId: 'nobody' })).body)
    expect(unknown.status).toBe(404)
    expect(unknown.body).toEqual({ error: 'unknown_meeting' })
    const notKept = await hook('POST', '/uploads', (await startBody({ externalId: 'chat-only' })).body)
    expect(notKept.status).toBe(409)
    expect(notKept.body).toEqual({ error: 'not_kept' })
    const wrongKey = await hook('POST', '/uploads', (await startBody({ keyId: randomUUID() })).body)
    expect(wrongKey.status).toBe(409)
    expect(wrongKey.body).toEqual({ error: 'wrong_key' })
    const tooBig = await hook('POST', '/uploads', (await startBody({ byteSize: MAX_AUDIO_BYTES + 1 })).body)
    expect(tooBig.status).toBe(413)
    expect((await hook('POST', '/uploads', (await startBody({ byteSize: 10 })).body)).status).toBe(400)
    expect((await hook('POST', '/uploads', (await startBody({ sha256: 'zz' })).body)).status).toBe(400)
    expect((await hook('POST', '/uploads', (await startBody({ envelope: 'short' })).body)).status).toBe(400)
    expect(
      (await hook('POST', '/uploads', (await startBody({ contentType: 'text/html' })).body)).status,
    ).toBe(400)
    expect((await hook('POST', '/uploads', { source: 'recorder' })).status).toBe(400)
    expect(s3.presigned).toEqual([])
    expect((await pool.query('SELECT 1 FROM compliance_audio')).rowCount).toBe(0)
  })

  it('keeps the audio away when the keep audio switch is off', async () => {
    const off = new ComplianceAudio({
      store: new ComplianceAudioStore(pool),
      cases: new ComplianceStore(pool),
      e2e: new E2eStore(pool),
      keys: listening.keys,
      audit: { record: async () => {} } as never,
      objects: s3.objects,
      index: blind,
      meetingKnown: async () => true,
      keepAudio: false,
    })
    await expect(off.start((await startBody()).body)).rejects.toMatchObject({ code: 'not_kept' })
  })

  it('hands out a presigned address, checks the object on completion and refuses a second delivery', async () => {
    const { body, sealed } = await startBody()
    const started = await hook('POST', '/uploads', body)
    expect(started.status).toBe(201)
    expect(started.body.upload).toMatchObject({
      method: 'PUT',
      headers: {
        'content-type': 'application/octet-stream',
        'content-length': String(body.byteSize),
        'x-amz-checksum-sha256': Buffer.from(body.sha256, 'hex').toString('base64'),
      },
    })
    expect(started.body.upload.url).toContain(`audio/${caseId.value}/${body.audioId}.bin`)
    expect(s3.presigned.at(-1)).toMatchObject({ size: body.byteSize, sha256: body.sha256, expiresIn: 900 })
    const key = `audio/${caseId.value}/${body.audioId}.bin`
    const early = await hook('POST', `/uploads/${body.audioId}/complete`, {})
    expect(early.status).toBe(409)
    expect(early.body).toEqual({ error: 'not_uploaded' })
    s3.put(key, Buffer.from(sealed.ciphertext.subarray(0, 100)))
    expect((await hook('POST', `/uploads/${body.audioId}/complete`, {})).body).toEqual({
      error: 'size_mismatch',
    })
    s3.put(key, Buffer.from(sealed.ciphertext), 'a'.repeat(64))
    expect((await hook('POST', `/uploads/${body.audioId}/complete`, {})).body).toEqual({
      error: 'checksum_mismatch',
    })
    expect(
      (await call(people.recipient, 'GET', `/api/listening/cases/${caseId.value}`)).body.audio,
    ).toBeNull()
    s3.put(key, Buffer.from(sealed.ciphertext))
    const done = await hook('POST', `/uploads/${body.audioId}/complete`, {})
    expect(done).toEqual({ status: 200, body: { audioId: body.audioId, status: 'ready' } })
    expect((await hook('POST', `/uploads/${body.audioId}/complete`, {})).status).toBe(200)
    expect((await hook('POST', `/uploads/${randomUUID()}/complete`, {})).status).toBe(404)
    expect((await hook('POST', `/uploads/${body.audioId}/complete`, {}, null)).status).toBe(401)
    const second = await hook('POST', '/uploads', (await startBody()).body)
    expect(second.status).toBe(409)
    expect(second.body).toEqual({ error: 'already_uploaded' })
    const stored = await pool.query('SELECT * FROM compliance_audio')
    expect(JSON.stringify(stored.rows)).not.toContain('meeting-1')
    audioId.value = body.audioId
  })

  const audioId = { value: '' }

  it('lets a recipient open the audio through the channel key and share it with the case readers', async () => {
    const summary = await call(people.recipient, 'GET', `/api/listening/cases/${caseId.value}`)
    expect(summary.body.audio).toMatchObject({ id: audioId.value, contentType: 'audio/mpeg' })
    expect((await rita.openAudio(caseId.value))?.equals(pcm)).toBe(true)
    const holders = await pool.query(
      "SELECT holder_kind, count(*)::int AS n FROM listening_envelopes WHERE subject_kind = 'audio' GROUP BY holder_kind ORDER BY holder_kind",
    )
    expect(holders.rows).toEqual([
      { holder_kind: 'channel', n: 1 },
      { holder_kind: 'recipient', n: 2 },
      { holder_kind: 'recovery', n: 1 },
    ])
    const audit = await pool.query("SELECT viewer_id, field FROM read_audit WHERE field = 'audio'")
    expect(audit.rows).toEqual([{ viewer_id: people.recipient, field: 'audio' }])
    const detail = await call(people.recipient, 'GET', `/api/listening/cases/${caseId.value}/audio`)
    expect(detail.body).toMatchObject({ envelope: expect.any(String), channel: null, holders: null })
  })

  it('serves a second reader from her own envelope and keeps the participant out', async () => {
    expect((await rosaBrowser.openAudio(caseId.value))?.equals(pcm)).toBe(true)
    const detail = await call(rosa, 'GET', `/api/listening/cases/${caseId.value}/audio`)
    expect(detail.body.envelope).toEqual(expect.any(String))
    for (const path of ['audio', 'audio/ciphertext'])
      expect((await call(renato, 'GET', `/api/listening/cases/${caseId.value}/${path}`)).status).toBe(404)
    expect(
      (
        await call(renato, 'POST', `/api/listening/cases/${caseId.value}/audio/envelopes`, {
          envelopes: [
            {
              target: {
                kind: 'recipient',
                id: renatoBrowser.keyId,
                publicKey: toBase64Url(renatoBrowser.pair.publicKey),
              },
              wrapped: toBase64Url(randomBytes(80)),
            },
          ],
        })
      ).status,
    ).toBe(404)
    expect((await call(people.admin, 'GET', `/api/listening/cases/${caseId.value}/audio`)).status).toBe(403)
    const forAnotherCase = await call(people.recipient, 'GET', `/api/listening/cases/${randomUUID()}/audio`)
    expect(forAnotherCase.status).toBe(404)
  })

  it('shares only with current readers of the case and never with the participant or a stranger', async () => {
    const reply = await call(
      people.recipient,
      'POST',
      `/api/listening/cases/${caseId.value}/audio/envelopes`,
      {
        envelopes: [
          {
            target: {
              kind: 'recipient',
              id: renatoBrowser.keyId,
              publicKey: toBase64Url(renatoBrowser.pair.publicKey),
            },
            wrapped: toBase64Url(randomBytes(80)),
          },
          {
            target: { kind: 'recipient', id: randomUUID(), publicKey: toBase64Url(randomBytes(32)) },
            wrapped: toBase64Url(randomBytes(80)),
          },
          {
            target: { kind: 'recovery', id: randomUUID(), publicKey: toBase64Url(randomBytes(32)) },
            wrapped: toBase64Url(randomBytes(80)),
          },
        ],
      },
    )
    expect(reply.body).toEqual({ created: 0, skipped: 3 })
    const renatoRows = await pool.query(
      "SELECT 1 FROM listening_envelopes WHERE subject_kind IN ('audio', 'case') AND holder_id = $1",
      [renatoBrowser.keyId],
    )
    expect(renatoRows.rowCount).toBe(0)
  })

  it('gives a new recipient the channel key and the audio through the normal grants, never to the participant', async () => {
    await call(people.peopleTeam, 'PUT', `/api/listening/recipients/${rui}`)
    await ruiBrowser.register()
    const before = await call(rui, 'GET', '/api/listening/channel-key')
    expect(before.body.key.envelope).toBeNull()
    expect(await rita.syncGrants()).toBeGreaterThan(0)
    expect(Buffer.from(await ruiBrowser.channelPrivateKey())).toEqual(Buffer.from(channel.pair.privateKey))
    const audioRows = await pool.query(
      "SELECT holder_kind, holder_id FROM listening_envelopes WHERE subject_kind = 'audio'",
    )
    expect(audioRows.rows.map((row) => row.holder_id)).toContain(ruiBrowser.keyId)
    expect(audioRows.rows.map((row) => row.holder_id)).not.toContain(renatoBrowser.keyId)
    expect((await ruiBrowser.openAudio(caseId.value))?.equals(pcm)).toBe(true)
    const channelRows = await pool.query(
      "SELECT holder_id FROM listening_envelopes WHERE subject_kind = 'channel' AND holder_kind = 'recipient'",
    )
    expect(channelRows.rows.map((row) => row.holder_id)).toContain(renatoBrowser.keyId)
  })

  it('lets the new recovery key hold the channel key and the audio after the holder changes', async () => {
    await call(people.peopleTeam, 'PUT', '/api/listening/recovery/holder', { personId: rosa })
    const code = generateRecoveryCode()
    const fresh = deriveRecoveryKeyPair(code)
    const registered = await call(rosa, 'PUT', '/api/listening/recovery/key', {
      publicKey: toBase64Url(fresh.publicKey),
    })
    expect(registered.status).toBe(200)
    expect(
      (
        await pool.query(
          "SELECT 1 FROM listening_envelopes WHERE holder_kind = 'recovery' AND subject_kind = 'channel'",
        )
      ).rowCount,
    ).toBe(0)
    expect(await rosaBrowser.syncGrants()).toBeGreaterThan(0)
    const rows = await pool.query(
      "SELECT subject_kind, holder_id, wrapped_key FROM listening_envelopes WHERE holder_kind = 'recovery' AND subject_kind IN ('channel', 'audio') ORDER BY subject_kind",
    )
    expect(rows.rows.map((row) => row.subject_kind)).toEqual(['audio', 'channel'])
    const channelRow = rows.rows[1]
    const contentKey = await unwrapContentKey(
      channelRow.wrapped_key,
      channelSubject(channel.keyId),
      { kind: 'recovery', id: channelRow.holder_id },
      fresh.privateKey,
    )
    const stored = await call(rosa, 'GET', '/api/listening/channel-key')
    const privateKey = await openContent(
      stored.body.key.ciphertext,
      contentKey,
      channelSubject(channel.keyId),
    )
    expect(Buffer.from(privateKey)).toEqual(Buffer.from(channel.pair.privateKey))
    const audioRow = rows.rows[0]
    const audioKey = await unwrapContentKey(
      audioRow.wrapped_key,
      audioSubject(audioId.value),
      { kind: 'recovery', id: audioRow.holder_id },
      fresh.privateKey,
    )
    expect(audioKey).toHaveLength(32)
  })

  it('replaces a pending upload of the same case and drops stale ones', async () => {
    const other = await sealCase('meeting-2', ['ana@example.com'])
    const first = await startBody({ externalId: 'meeting-2' })
    const started = await hook('POST', '/uploads', first.body)
    expect(started.status).toBe(201)
    const firstKey = `audio/${other}/${first.body.audioId}.bin`
    s3.put(firstKey, Buffer.from(first.sealed.ciphertext))
    const second = await startBody({ externalId: 'meeting-2' })
    expect((await hook('POST', '/uploads', second.body)).status).toBe(201)
    expect(s3.removed).toContain(firstKey)
    expect((await pool.query('SELECT id FROM compliance_audio WHERE case_id = $1', [other])).rows).toEqual([
      { id: second.body.audioId },
    ])
    const taken = await hook(
      'POST',
      '/uploads',
      (await startBody({ externalId: 'meeting-1', audioId: second.body.audioId })).body,
    )
    expect(taken.status).toBe(409)
    await pool.query("UPDATE compliance_audio SET expires_at = now() - interval '3 hours' WHERE id = $1", [
      second.body.audioId,
    ])
    const third = await startBody({ externalId: 'meeting-2' })
    expect((await hook('POST', '/uploads', third.body)).status).toBe(201)
    expect((await pool.query('SELECT id FROM compliance_audio WHERE case_id = $1', [other])).rows).toEqual([
      { id: third.body.audioId },
    ])
  })

  it('deletes the audio object and its envelopes once the case is discarded', async () => {
    const audio = new ComplianceAudio({
      store: new ComplianceAudioStore(pool),
      cases: new ComplianceStore(pool),
      e2e: new E2eStore(pool),
      keys: listening.keys,
      audit: { record: async () => {} } as never,
      objects: s3.objects,
      index: blind,
      meetingKnown: async () => true,
      keepAudio: true,
    })
    const key = `audio/${caseId.value}/${audioId.value}.bin`
    s3.put(key, Buffer.from('ciphertext'))
    expect(await audio.purge()).toBe(0)
    expect(await new ComplianceStore(pool).discard(blind('compliance_case', 'recorder:meeting-1'))).toBe(
      caseId.value,
    )
    expect((await call(people.recipient, 'GET', `/api/listening/cases/${caseId.value}/audio`)).status).toBe(
      404,
    )
    expect(await audio.purge()).toBe(1)
    expect(s3.removed).toContain(key)
    expect(s3.stored.has(key)).toBe(false)
    expect(
      (await pool.query('SELECT 1 FROM compliance_audio WHERE case_id = $1', [caseId.value])).rowCount,
    ).toBe(0)
    expect(
      (
        await pool.query(
          "SELECT 1 FROM listening_envelopes WHERE subject_kind = 'audio' AND subject_id = $1",
          [audioId.value],
        )
      ).rowCount,
    ).toBe(0)
    expect((await pool.query('SELECT 1 FROM listening_channel_key')).rowCount).toBe(1)
    const again = await hook('POST', '/uploads', (await startBody()).body)
    expect(again.status).toBe(409)
    expect(again.body).toEqual({ error: 'not_kept' })
    expect(await audio.purge()).toBe(0)
  })
})
