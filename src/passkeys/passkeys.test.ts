import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { SessionStore } from '../auth/sessions.js'
import type { Config } from '../config.js'
import { people } from '../core/fixtures.js'
import { CoreStore } from '../core/store.js'
import type { Person } from '../core/types.js'
import type { Pool } from '../db/pool.js'
import { openTestDatabase, testDatabaseUrl } from '../db/test-database.js'
import { createListeningModule, type ListeningModule } from '../listening/index.js'
import { createTestVault } from '../security/testing.js'
import { createApp } from '../server/app.js'
import { createPasskeysModule, PasskeyStore } from './index.js'
import { SoftwareAuthenticator } from './software-authenticator.js'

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
const HOUR = 60 * 60 * 1000
const MINUTE = 60 * 1000

const person = (id: string, name: string): Person => ({
  id,
  name,
  preferredName: null,
  workEmail: `${name.toLowerCase()}@example.com`,
  positionId: null,
  teamId: null,
  leaderId: id === people.ceo ? null : people.ceo,
  status: 'active',
  startDate: '2025-01-06',
  endDate: null,
})

const rpID = new URL(config.baseUrl).hostname

const device = (userVerified = true) =>
  new SoftwareAuthenticator({ rpID, origin: config.baseUrl, userVerified })

describe.skipIf(!testDatabaseUrl)('passkey step-up for the listening channel', () => {
  let pool: Pool
  let close: () => Promise<void>
  let app: ReturnType<typeof createApp>
  let listening: ListeningModule
  let sessions: SessionStore
  let clock = new Date()
  const notices: { userId: string; text: string }[] = []
  const ritaPhone = device()
  const renatoPhone = device()

  const noticesTo = (name: string) =>
    notices.filter((notice) => notice.userId === `U-${name}@example.com`).map((notice) => notice.text)

  const open = async (as: string) => {
    const { token } = await sessions.create(as)
    return token
  }

  const send = async (token: string, method: string, path: string, body?: unknown) => {
    const response = await app.request(path, {
      method,
      headers: { cookie: `colmeia_session=${token}`, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    return { status: response.status, body: await response.json() }
  }

  const registerOn = async (token: string, authenticator: SoftwareAuthenticator, origin?: string) => {
    const options = await send(token, 'POST', '/api/passkeys/registration/options')
    expect(options.status).toBe(200)
    return send(
      token,
      'POST',
      '/api/passkeys/registration/verify',
      authenticator.register(options.body, origin),
    )
  }

  const confirmOn = async (token: string, authenticator: SoftwareAuthenticator, origin?: string) => {
    const options = await send(token, 'POST', '/api/passkeys/authentication/options')
    expect(options.status).toBe(200)
    return send(
      token,
      'POST',
      '/api/passkeys/authentication/verify',
      authenticator.assert(options.body, origin),
    )
  }

  beforeAll(async () => {
    const db = await openTestDatabase()
    pool = db.pool
    close = db.close
    const vault = await createTestVault(pool)
    const core = new CoreStore(pool, vault)
    sessions = new SessionStore(pool, () => clock.getTime())
    await core.upsertPerson(person(people.ceo, 'Ana'))
    await core.upsertPerson(person(people.analyst, 'Bruna'))
    await core.upsertPerson(person(people.peopleTeam, 'Lia'))
    await core.upsertPerson(person(people.recipient, 'Rita'))
    await core.upsertPerson(person(renato, 'Renato'))
    await core.upsertPerson(person(people.admin, 'Otto'))
    await sessions.grantRole(people.peopleTeam, 'people_team')
    const store = new PasskeyStore(pool)
    listening = createListeningModule({
      pool,
      core,
      vault,
      roles: sessions,
      passkeys: store,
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
      now: () => clock,
    })
    const passkeys = createPasskeysModule({
      store,
      sessions,
      people: core,
      notify: (personId, change) => listening.service.passkeyChanged(personId, change),
      baseUrl: config.baseUrl,
      now: () => clock,
    })
    app = createApp({ config, core, sessions, listening, passkeys })
  })

  afterAll(async () => {
    listening.service.stopCleaner()
    await close()
  })

  it('keeps recipients out of the reports until a passkey proves the session', async () => {
    const lia = await open(people.peopleTeam)
    await send(lia, 'PUT', `/api/listening/recipients/${people.recipient}`)
    await send(lia, 'PUT', `/api/listening/recipients/${renato}`)
    const rita = await open(people.recipient)
    for (const path of ['/api/listening/reports', `/api/listening/reports/${renato}`]) {
      expect(await send(rita, 'GET', path)).toEqual({ status: 403, body: { error: 'passkey_required' } })
    }
    expect(await send(rita, 'POST', `/api/listening/reports/${renato}/status`, { status: 'closed' })).toEqual(
      {
        status: 403,
        body: { error: 'passkey_required' },
      },
    )
    expect((await send(lia, 'GET', '/api/listening/reports')).body).toEqual({ error: 'forbidden' })
    expect((await send(rita, 'GET', '/api/listening/recipients')).status).toBe(200)
  })

  it('refuses passkeys to people who do not receive the channel', async () => {
    const bruna = await open(people.analyst)
    expect((await send(bruna, 'GET', '/api/passkeys/status')).status).toBe(403)
    expect((await send(bruna, 'POST', '/api/passkeys/registration/options')).body).toEqual({
      error: 'forbidden',
    })
  })

  it('registers the first passkey inside the window, proves the session and tells everyone', async () => {
    const rita = await open(people.recipient)
    expect((await send(rita, 'GET', '/api/passkeys/status')).body).toMatchObject({
      registered: false,
      fresh: false,
      canRegister: true,
    })
    const registered = await registerOn(rita, ritaPhone)
    expect(registered.status).toBe(200)
    expect(registered.body).toMatchObject({ registered: true, fresh: true, canRegister: true })
    expect((await send(rita, 'GET', '/api/listening/reports')).status).toBe(200)
    expect(noticesTo('rita').at(-1)).toContain('chave de acesso foi registrada na sua conta')
    expect(noticesTo('renato').at(-1)).toBe('Rita registrou uma chave de acesso para ler o canal de escuta.')
    expect((await registerOn(await open(renato), renatoPhone)).status).toBe(200)
    expect(noticesTo('rita').at(-1)).toBe('Renato registrou uma chave de acesso para ler o canal de escuta.')
    const { rows } = await pool.query('SELECT * FROM passkey_credentials')
    expect(rows).toHaveLength(2)
    expect(Object.keys(rows[0] ?? {}).sort()).toEqual([
      'counter',
      'created_at',
      'credential_id',
      'person_id',
      'public_key',
      'transports',
    ])
    expect(rows.find((row) => row.person_id === people.recipient)).toMatchObject({ transports: ['internal'] })
  })

  it('binds the proof to the session that made it', async () => {
    const other = await open(people.recipient)
    expect((await send(other, 'GET', '/api/listening/reports')).body).toEqual({ error: 'passkey_required' })
    const confirmed = await confirmOn(other, ritaPhone)
    expect(confirmed.body).toMatchObject({ fresh: true })
    expect((await send(other, 'GET', '/api/listening/reports')).status).toBe(200)
    const third = await open(people.recipient)
    expect((await send(third, 'GET', '/api/listening/reports')).status).toBe(403)
  })

  it('takes each challenge once and only from the right device, origin and verification', async () => {
    const token = await open(people.recipient)
    const options = await send(token, 'POST', '/api/passkeys/authentication/options')
    expect(options.body.allowCredentials).toEqual([
      expect.objectContaining({ id: ritaPhone.id, transports: ['internal'] }),
    ])
    expect(options.body.userVerification).toBe('required')
    const assertion = ritaPhone.assert(options.body)
    expect((await send(token, 'POST', '/api/passkeys/authentication/verify', assertion)).status).toBe(200)
    expect(await send(token, 'POST', '/api/passkeys/authentication/verify', assertion)).toEqual({
      status: 400,
      body: { error: 'invalid_challenge' },
    })

    const attempts = [
      [ritaPhone, 'https://evil.example.com'],
      [device(false), undefined],
      [renatoPhone, undefined],
    ] as const
    for (const [authenticator, origin] of attempts) {
      const fresh = await open(people.recipient)
      const request = await send(fresh, 'POST', '/api/passkeys/authentication/options')
      const result = await send(
        fresh,
        'POST',
        '/api/passkeys/authentication/verify',
        authenticator.assert(request.body, origin),
      )
      expect(result).toEqual({ status: 400, body: { error: 'verification_failed' } })
      expect((await send(fresh, 'GET', '/api/listening/reports')).status).toBe(403)
    }
  })

  it('expires the proof after 15 minutes and the challenge after 5', async () => {
    const token = await open(people.recipient)
    await confirmOn(token, ritaPhone)
    clock = new Date(clock.getTime() + 14 * MINUTE)
    expect((await send(token, 'GET', '/api/listening/reports')).status).toBe(200)
    clock = new Date(clock.getTime() + 2 * MINUTE)
    expect((await send(token, 'GET', '/api/listening/reports')).body).toEqual({ error: 'passkey_required' })
    const options = await send(token, 'POST', '/api/passkeys/authentication/options')
    const assertion = ritaPhone.assert(options.body)
    clock = new Date(clock.getTime() + 6 * MINUTE)
    expect(await send(token, 'POST', '/api/passkeys/authentication/verify', assertion)).toEqual({
      status: 400,
      body: { error: 'invalid_challenge' },
    })
  })

  it('needs a fresh passkey to add a second one or to remove one, and tells everyone either way', async () => {
    const token = await open(people.recipient)
    expect((await send(token, 'POST', '/api/passkeys/registration/options')).body).toEqual({
      error: 'passkey_required',
    })
    await confirmOn(token, ritaPhone)
    const tablet = device()
    expect((await registerOn(token, tablet)).body).toMatchObject({ registered: true })
    const options = await send(token, 'POST', '/api/passkeys/authentication/options')
    expect(options.body.allowCredentials).toHaveLength(2)
    const stale = await open(people.recipient)
    expect((await send(stale, 'DELETE', `/api/passkeys/${tablet.id}`)).body).toEqual({
      error: 'passkey_required',
    })
    const removed = await send(token, 'DELETE', `/api/passkeys/${tablet.id}`)
    expect(removed.status).toBe(200)
    expect(removed.body.passkeys).toHaveLength(1)
    expect(noticesTo('rita').at(-1)).toContain('chave de acesso foi removida')
    expect(noticesTo('renato').at(-1)).toBe('Rita removeu uma chave de acesso para ler o canal de escuta.')
    expect((await send(token, 'DELETE', `/api/passkeys/${tablet.id}`)).status).toBe(404)
  })

  it('closes first registration 24 hours after the person joined the list', async () => {
    const lia = await open(people.peopleTeam)
    await send(lia, 'PUT', `/api/listening/recipients/${people.admin}`)
    const otto = await open(people.admin)
    expect((await send(otto, 'GET', '/api/passkeys/status')).body).toMatchObject({ canRegister: true })
    clock = new Date(clock.getTime() + 25 * HOUR)
    const late = await open(people.admin)
    expect((await send(late, 'GET', '/api/passkeys/status')).body).toMatchObject({
      registered: false,
      canRegister: false,
    })
    expect(await send(late, 'POST', '/api/passkeys/registration/options')).toEqual({
      status: 403,
      body: { error: 'registration_closed' },
    })
    expect(
      (await pool.query('SELECT * FROM passkey_credentials WHERE person_id = $1', [people.admin])).rows,
    ).toEqual([])
  })

  it('deletes the passkeys of a recipient taken off the list', async () => {
    const count = async () =>
      (await pool.query('SELECT 1 FROM passkey_credentials WHERE person_id = $1', [renato])).rows.length
    expect(await count()).toBe(1)
    const removed = await send(await open(people.peopleTeam), 'DELETE', `/api/listening/recipients/${renato}`)
    expect(removed.status).toBe(200)
    expect(await count()).toBe(0)
    expect(noticesTo('renato').at(-1)).toBe('Você deixou de receber os relatos do canal de escuta.')
    expect((await send(await open(renato), 'GET', '/api/listening/reports')).body).toEqual({
      error: 'forbidden',
    })
  })
})
