import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Config } from '../config.js'
import { people } from '../core/fixtures.js'
import { CoreStore } from '../core/store.js'
import type { Person } from '../core/types.js'
import { openTestDatabase, testDatabaseUrl } from '../db/test-database.js'
import { createApp } from '../server/app.js'
import type { IdTokenClaims } from './google.js'
import { jwkOf, pair, signToken, validClaims } from './google-fixtures.js'
import { safeReturnPath } from './routes.js'
import { SessionStore } from './sessions.js'

const NOW_MS = 1_800_000_000_000

const config: Config = {
  port: 3000,
  baseUrl: 'https://people.example.com',
  sessionSecret: 'a'.repeat(32),
  google: {
    clientId: 'client-id',
    clientSecret: 'client-secret',
    allowedDomains: ['example.com'],
    callbackPath: '/auth/google/callback',
    appClientIds: ['app-android', 'app-ios'],
  },
  roleGrants: { 'lia@example.com': ['people_team', 'admin'], 'ana@example.com': ['people_team'] },
}

const person = (id: string, email: string, status: Person['status'] = 'active'): Person => ({
  id,
  name: email,
  preferredName: null,
  workEmail: email,
  positionId: null,
  teamId: null,
  leaderId: null,
  status,
  startDate: null,
  endDate: null,
})

function googleFetch(email: string, nonce: () => string): typeof fetch {
  return (async (input: string | URL | Request) => {
    const url = String(input)
    if (url.startsWith('https://oauth2.googleapis.com/token')) {
      const token = signToken({ ...validClaims(NOW_MS / 1000), email, nonce: nonce() })
      return new Response(JSON.stringify({ id_token: token }), { status: 200 })
    }
    return new Response(JSON.stringify({ keys: [jwkOf(pair.publicKey, 'k1')] }), { status: 200 })
  }) as typeof fetch
}

function cookieFrom(response: Response, name: string): string | undefined {
  const header = response.headers.getSetCookie().find((value) => value.startsWith(`${name}=`))
  return header?.split(';')[0]?.slice(name.length + 1)
}

describe.skipIf(!testDatabaseUrl)('google sign-in', () => {
  let core: CoreStore
  let sessions: SessionStore
  let close: () => Promise<void>
  let db: Awaited<ReturnType<typeof openTestDatabase>>

  beforeAll(async () => {
    db = await openTestDatabase()
    close = db.close
    core = new CoreStore(db.pool)
    sessions = new SessionStore(db.pool, () => NOW_MS)
    await core.upsertPerson(person(people.analyst, 'ana@example.com'))
    await core.upsertPerson(person(people.peer, 'eva@example.com', 'offboarded'))
    await sessions.grantRole(people.analyst, 'people_team')
  })

  afterAll(async () => {
    await close()
  })

  async function signIn(email: string, start = '/auth/google/start', store = sessions) {
    let nonce = ''
    const app = createApp({
      config,
      core,
      sessions: store,
      fetch: googleFetch(email, () => nonce),
      now: () => NOW_MS,
    })
    const started = await app.request(start)
    const location = new URL(started.headers.get('location') as string)
    nonce = location.searchParams.get('nonce') as string
    const state = location.searchParams.get('state') as string
    const stateCookie = cookieFrom(started, 'colmeia_google_state')
    const returnCookie = cookieFrom(started, 'colmeia_return_to')
    const cookie = [
      `colmeia_google_state=${stateCookie}`,
      returnCookie ? `colmeia_return_to=${returnCookie}` : '',
    ]
      .filter(Boolean)
      .join('; ')
    const callback = await app.request(`/auth/google/callback?code=c1&state=${encodeURIComponent(state)}`, {
      headers: { cookie },
    })
    return { app, callback, session: cookieFrom(callback, 'colmeia_session') }
  }

  it('opens only the training to who is not on the early access list', async () => {
    const early = new SessionStore(db.pool, () => NOW_MS, { earlyAccess: new Set(['tia@example.com']) })
    const statusOf = async (email: string, path: string) => {
      const { app, session } = await signIn(email, '/auth/google/start', early)
      const answer = await app.request(path, { headers: { cookie: `colmeia_session=${session}` } })
      return { status: answer.status, body: await answer.json().catch(() => null) }
    }
    expect(await statusOf('nina@example.com', '/api/me')).toMatchObject({
      status: 200,
      body: { trainingOnly: true },
    })
    expect((await statusOf('nina@example.com', '/api/learning/me')).status).toBe(404)
    for (const path of ['/api/profile/x', '/api/people/x', '/api/feedback', '/api/learningx', '/api/me/x'])
      expect((await statusOf('nina@example.com', path)).status).toBe(401)
    for (const email of ['tia@example.com', 'ana@example.com', 'lia@example.com'])
      expect(await statusOf(email, '/api/me')).toMatchObject({ status: 200, body: { trainingOnly: false } })
  })

  it('sends people to Google restricted to the company domain', async () => {
    const app = createApp({ config, core, sessions, now: () => NOW_MS })
    const start = await app.request('/auth/google/start')
    const location = new URL(start.headers.get('location') as string)
    expect(location.host).toBe('accounts.google.com')
    expect(location.searchParams.get('hd')).toBe('example.com')
    expect(location.searchParams.get('redirect_uri')).toBe('https://people.example.com/auth/google/callback')
  })

  it('signs in a registered person and returns them with roles', async () => {
    const { app, callback, session } = await signIn('ana@example.com')
    expect(callback.headers.get('location')).toBe('/')
    expect(session).toBeTruthy()
    const me = await app.request('/api/me', { headers: { cookie: `colmeia_session=${session}` } })
    expect(me.status).toBe(200)
    expect(await me.json()).toMatchObject({
      person: { workEmail: 'ana@example.com' },
      roles: ['employee', 'people_team'],
      leads: false,
    })
  })

  it('tells whether the person leads someone who still works at the company', async () => {
    await core.upsertPerson({
      ...person(people.payroll, 'rui@example.com', 'offboarded'),
      leaderId: people.analyst,
    })
    const { app, session } = await signIn('ana@example.com')
    const before = await app.request('/api/me', { headers: { cookie: `colmeia_session=${session}` } })
    expect(await before.json()).toMatchObject({ leads: false })
    await core.upsertPerson({ ...person(people.manager, 'bia@example.com'), leaderId: people.analyst })
    const after = await app.request('/api/me', { headers: { cookie: `colmeia_session=${session}` } })
    expect(await after.json()).toMatchObject({ leads: true })
  })

  it('registers anyone from the company domain on the first sign-in, as an employee', async () => {
    const { app, callback, session } = await signIn('zoe@example.com')
    expect(callback.headers.get('location')).toBe('/')
    const me = await app.request('/api/me', { headers: { cookie: `colmeia_session=${session}` } })
    expect(await me.json()).toMatchObject({
      person: { workEmail: 'zoe@example.com', status: 'active', leaderId: null },
      roles: ['employee'],
    })
    await signIn('zoe@example.com')
    expect((await core.listPeople()).filter((p) => p.workEmail === 'zoe@example.com')).toHaveLength(1)
  })

  it('applies the configured role grants at sign-in', async () => {
    const { app, session } = await signIn('lia@example.com')
    const me = await app.request('/api/me', { headers: { cookie: `colmeia_session=${session}` } })
    const body = (await me.json()) as { roles: string[] }
    expect([...body.roles].sort()).toEqual(['admin', 'employee', 'people_team'])
  })

  it('ends at sign-in the roles that are not on the list', async () => {
    await core.upsertPerson(person(people.director, 'caio@example.com'))
    await sessions.grantRole(people.director, 'payroll')
    await sessions.grantRole(people.analyst, 'payroll')
    const rolesAfterSignIn = async (email: string) => {
      const { app, session } = await signIn(email)
      const me = await app.request('/api/me', { headers: { cookie: `colmeia_session=${session}` } })
      return ((await me.json()) as { roles: string[] }).roles
    }
    expect(await rolesAfterSignIn('caio@example.com')).toEqual(['employee'])
    expect(await rolesAfterSignIn('ana@example.com')).toEqual(['employee', 'people_team'])
  })

  it('returns to the page that asked for the sign-in', async () => {
    const back = '/oauth/authorize?client_id=c&state=a%26b'
    const { callback, session } = await signIn(
      'ana@example.com',
      `/auth/google/start?return_to=${encodeURIComponent(back)}`,
    )
    expect(session).toBeTruthy()
    expect(callback.headers.get('location')).toBe(back)
  })

  it('ignores a return address outside Colmeia', async () => {
    const { callback } = await signIn(
      'ana@example.com',
      '/auth/google/start?return_to=https://evil.example.com',
    )
    expect(callback.headers.get('location')).toBe('/')
  })

  it('refuses people who were offboarded', async () => {
    expect((await signIn('eva@example.com')).callback.headers.get('location')).toBe(
      '/?auth_error=not_registered',
    )
  })

  it('rejects a callback without the state cookie', async () => {
    const app = createApp({ config, core, sessions, now: () => NOW_MS })
    const callback = await app.request('/auth/google/callback?code=c1&state=x')
    expect(callback.headers.get('location')).toBe('/?auth_error=invalid_state')
  })

  const appClaims = (claims: Partial<IdTokenClaims> = {}): Partial<IdTokenClaims> => ({
    ...validClaims(NOW_MS / 1000),
    aud: 'app-android',
    iat: NOW_MS / 1000 - 30,
    ...claims,
  })

  async function signInFromApp(
    claims: Partial<IdTokenClaims>,
    options: { returnTo?: string; headers?: Record<string, string>; appClientIds?: string[] } = {},
  ) {
    const google = { ...config.google, appClientIds: options.appClientIds ?? config.google.appClientIds }
    const app = createApp({
      config: { ...config, google },
      core,
      sessions,
      fetch: googleFetch('', () => ''),
      now: () => NOW_MS,
    })
    const body = new URLSearchParams({ credential: signToken(claims) })
    if (options.returnTo) body.set('return_to', options.returnTo)
    const response = await app.request('/auth/app', { method: 'POST', body, headers: options.headers })
    return { app, response, session: cookieFrom(response, 'colmeia_session') }
  }

  it.each(['app-android', 'app-ios'])(
    'signs in from the phone app with a token issued to %s',
    async (aud) => {
      const { app, response, session } = await signInFromApp(appClaims({ aud }), {
        returnTo: '/people/1',
        headers: { 'sec-fetch-site': 'none', origin: 'null' },
      })
      expect(response.status).toBe(303)
      expect(response.headers.get('location')).toBe('/people/1')
      const me = await app.request('/api/me', { headers: { cookie: `colmeia_session=${session}` } })
      expect(await me.json()).toMatchObject({ person: { workEmail: 'ana@example.com' } })
    },
  )

  it.each([
    ['a token of the web client', appClaims({ aud: 'client-id' }), 'invalid_token'],
    ['an old token', appClaims({ iat: NOW_MS / 1000 - 601 }), 'invalid_token'],
    ['a token without the issue time', appClaims({ iat: undefined }), 'invalid_token'],
    ['a token from the future', appClaims({ iat: NOW_MS / 1000 + 120 }), 'invalid_token'],
    ['another company', appClaims({ email: 'eve@other.com', hd: 'other.com' }), 'domain_not_allowed'],
    ['an offboarded person', appClaims({ email: 'eva@example.com' }), 'not_registered'],
  ])('refuses %s from the phone app', async (_, claims, code) => {
    const { response, session } = await signInFromApp(claims)
    expect(response.headers.get('location')).toBe(`/?auth_error=${code}`)
    expect(session).toBeUndefined()
  })

  it('refuses a phone sign-in posted by another site', async () => {
    const { response, session } = await signInFromApp(appClaims(), {
      headers: { 'sec-fetch-site': 'cross-site', origin: 'https://evil.example.com' },
    })
    expect(response.status).toBe(403)
    expect(session).toBeUndefined()
  })

  it('keeps the phone sign-in off until its clients are configured', async () => {
    expect((await signInFromApp(appClaims(), { appClientIds: [] })).response.status).toBe(503)
  })

  it('protects the API and ends the session on sign-out', async () => {
    const { app, session } = await signIn('ana@example.com')
    expect((await app.request('/api/me')).status).toBe(401)
    const signOut = await app.request('/auth/sign-out', {
      method: 'POST',
      headers: { cookie: `colmeia_session=${session}` },
    })
    expect(signOut.status).toBe(204)
    expect((await app.request('/api/me', { headers: { cookie: `colmeia_session=${session}` } })).status).toBe(
      401,
    )
  })

  it('keeps a session started under the previous cookie name and ends it on sign-out', async () => {
    const { app, session } = await signIn('ana@example.com')
    const previous = { cookie: `enxame_session=${session}` }
    expect((await app.request('/api/me', { headers: previous })).status).toBe(200)
    const signOut = await app.request('/auth/sign-out', { method: 'POST', headers: previous })
    expect(signOut.status).toBe(204)
    expect(signOut.headers.getSetCookie().some((cookie) => cookie.startsWith('enxame_session=;'))).toBe(true)
    expect((await app.request('/api/me', { headers: previous })).status).toBe(401)
  })

  it('drops sessions of a person who gets offboarded', async () => {
    const { app, session } = await signIn('ana@example.com')
    await core.upsertPerson(person(people.analyst, 'ana@example.com', 'offboarded'))
    expect((await app.request('/api/me', { headers: { cookie: `colmeia_session=${session}` } })).status).toBe(
      401,
    )
  })
})

describe('sign-in return path', () => {
  it.each([
    ['/oauth/authorize?a=1', '/oauth/authorize?a=1'],
    ['/people/123', '/people/123'],
    ['//evil.example.com', undefined],
    ['/\\evil.example.com', undefined],
    ['https://evil.example.com', undefined],
    ['/line\nbreak', undefined],
    ['', undefined],
    [undefined, undefined],
  ])('keeps %s as %s', (value, expected) => {
    expect(safeReturnPath(value)).toBe(expected)
  })
})
