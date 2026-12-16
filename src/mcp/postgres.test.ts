import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { jwkOf, pair, signToken, validClaims } from '../auth/google-fixtures.js'
import { SessionStore } from '../auth/sessions.js'
import type { Config } from '../config.js'
import { people } from '../core/fixtures.js'
import { CoreStore } from '../core/store.js'
import type { Person } from '../core/types.js'
import type { Pool } from '../db/pool.js'
import { openTestDatabase, testDatabaseUrl } from '../db/test-database.js'
import { ReadAudit } from '../security/audit.js'
import { createTestVault } from '../security/testing.js'
import { createApp } from '../server/app.js'
import { createPostgresOAuthStore, type OAuthStore } from './store.js'
import { authorizeQuery, exchange, hiddenFields, pkcePair, registerClient } from './testing.js'

const NOW_MS = 1_800_000_000_000
const base = 'https://people.example.com'
const redirectUri = 'http://localhost:33418/callback'

const config: Config = {
  port: 3000,
  baseUrl: base,
  sessionSecret: 'a'.repeat(32),
  google: {
    clientId: 'client-id',
    clientSecret: 'client-secret',
    allowedDomains: ['example.com'],
    callbackPath: '/auth/google/callback',
  },
  roleGrants: {},
}

const ana: Person = {
  id: people.analyst,
  name: 'Ana Teste',
  preferredName: null,
  workEmail: 'ana@example.com',
  positionId: null,
  teamId: null,
  leaderId: null,
  status: 'active',
  startDate: null,
  endDate: null,
}

const cookieFrom = (response: Response, name: string) =>
  response.headers
    .getSetCookie()
    .find((value) => value.startsWith(`${name}=`))
    ?.split(';')[0]
    ?.slice(name.length + 1)

describe.skipIf(!testDatabaseUrl)('MCP on PostgreSQL', () => {
  let pool: Pool
  let close: () => Promise<void>
  let core: CoreStore
  let clock = NOW_MS
  let store: OAuthStore

  beforeAll(async () => {
    const db = await openTestDatabase()
    pool = db.pool
    close = db.close
    core = new CoreStore(pool, await createTestVault(pool))
    store = createPostgresOAuthStore(pool, () => clock)
    await core.upsertPerson(ana)
    await core.writeField(ana.id, 'phone', '+55 21 90000-1111')
  })

  afterAll(async () => {
    await close()
  })

  it('keeps codes single use, expires grants and revokes them', async () => {
    const client = await store.addClient({ name: 'Claude Code', redirectUris: [redirectUri] })
    expect(await store.getClient(client.id)).toMatchObject({
      name: 'Claude Code',
      redirectUris: [redirectUri],
    })
    const grant = { clientId: client.id, personId: ana.id, scope: 'colmeia', redirectUri, codeChallenge: 'c' }
    const code = await store.issue('code', grant, 60_000)
    expect(await store.take('access', code)).toBeUndefined()
    expect(await store.take('code', code)).toMatchObject({
      kind: 'code',
      personId: ana.id,
      codeChallenge: 'c',
    })
    expect(await store.take('code', code)).toBeUndefined()
    const access = await store.issue('access', grant, 60_000)
    expect(await store.find('access', access)).toMatchObject({ clientId: client.id })
    clock += 61_000
    expect(await store.find('access', access)).toBeUndefined()
    const refresh = await store.issue('refresh', grant, 60_000)
    await store.revoke(refresh)
    expect(await store.take('refresh', refresh)).toBeUndefined()
    const { rows } = await pool.query('SELECT count(*)::int AS count FROM mcp_grants WHERE expires_at < $1', [
      new Date(clock),
    ])
    expect(rows[0].count).toBe(0)
    clock = NOW_MS
  })

  it('connects an assistant with the Google sign-in and reads as the person, with the read audit', async () => {
    let nonce = ''
    const sessions = new SessionStore(pool, () => clock)
    const app = createApp({
      config,
      core,
      sessions,
      mcp: { store },
      now: () => clock,
      fetch: (async (input: string | URL | Request) => {
        if (String(input).startsWith('https://oauth2.googleapis.com/token')) {
          const token = signToken({ ...validClaims(NOW_MS / 1000), email: ana.workEmail, nonce })
          return new Response(JSON.stringify({ id_token: token }), { status: 200 })
        }
        return new Response(JSON.stringify({ keys: [jwkOf(pair.publicKey, 'k1')] }), { status: 200 })
      }) as typeof fetch,
    })
    const { verifier, challenge } = pkcePair()
    const clientId = await registerClient(app, redirectUri)
    const query = authorizeQuery({ clientId, redirectUri, challenge, resource: `${base}/mcp` })

    const toSignIn = await app.request(`/oauth/authorize?${query}`)
    const started = await app.request(toSignIn.headers.get('location') as string)
    const google = new URL(started.headers.get('location') as string)
    nonce = google.searchParams.get('nonce') as string
    const callback = await app.request(
      `/auth/google/callback?code=c1&state=${encodeURIComponent(google.searchParams.get('state') as string)}`,
      {
        headers: {
          cookie: `colmeia_google_state=${cookieFrom(started, 'colmeia_google_state')}; colmeia_return_to=${cookieFrom(started, 'colmeia_return_to')}`,
        },
      },
    )
    expect(callback.headers.get('location')).toBe(`/oauth/authorize?${query}`)
    const cookie = `colmeia_session=${cookieFrom(callback, 'colmeia_session')}`

    const consent = await app.request(callback.headers.get('location') as string, { headers: { cookie } })
    expect(consent.status).toBe(200)
    const approved = await app.request('/oauth/authorize', {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ ...hiddenFields(await consent.text()), decision: 'allow' }).toString(),
    })
    const code = new URL(approved.headers.get('location') as string).searchParams.get('code') as string
    const tokens = (await (
      await exchange(app, {
        grant_type: 'authorization_code',
        code,
        client_id: clientId,
        redirect_uri: redirectUri,
        code_verifier: verifier,
      })
    ).json()) as { access_token: string }

    const answer = await app.request('/mcp', {
      method: 'POST',
      headers: { authorization: `Bearer ${tokens.access_token}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'get_my_profile', arguments: { fields: ['phone'] } },
      }),
    })
    const body = (await answer.json()) as { result: { content: { text: string }[]; isError: boolean } }
    expect(body.result.isError).toBe(false)
    expect(JSON.parse(body.result.content[0]?.text as string)).toMatchObject({
      person: { workEmail: ana.workEmail },
      fields: [{ field: 'phone', tier: 'personal', value: '+55 21 90000-1111' }],
    })
    const audit = await new ReadAudit(pool).listForSubject({ kind: 'person', id: ana.id })
    expect(audit[0]).toMatchObject({
      viewerId: ana.id,
      field: 'phone',
      purpose: 'mcp:get_my_profile',
      allowed: true,
    })

    const web = await app.request('/api/me', { headers: { authorization: `Bearer ${tokens.access_token}` } })
    expect(web.status).toBe(401)
  })
})
