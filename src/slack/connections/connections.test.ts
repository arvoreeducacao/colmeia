import { randomBytes } from 'node:crypto'
import { Hono } from 'hono'
import { beforeEach, describe, expect, it } from 'vitest'
import { type AuthEnv, SESSION_COOKIE } from '../../auth/middleware.js'
import { createTokenCipher } from '../../recruiting/channels/token-cipher.js'
import { createMemorySlackClimateNotices } from './climate-notice.js'
import {
  climateNoticeEnabled,
  createSlackConnections,
  createUnavailableSlackConnections,
  SLACK_USER_SCOPES,
  sendClimateNotice,
} from './index.js'
import { signConnectState } from './state.js'
import { createMemorySlackConnectionStore } from './testing.js'

const ana = '00000000-0000-4000-8000-000000000004'
const bruno = '00000000-0000-4000-8000-000000000005'
const secret = 'a'.repeat(32)
const NOW = 1_800_000_000_000
const allScopes = SLACK_USER_SCOPES.join(',')

function setup(
  options: { slackEmail?: string | null; scope?: string; accessOk?: boolean; authTestOk?: boolean } = {},
) {
  const cipher = createTokenCipher(randomBytes(32).toString('base64'))
  const store = createMemorySlackConnectionStore()
  const calls: { method: string; auth: string | null; body: URLSearchParams }[] = []
  const slack = {
    email: options.slackEmail === undefined ? 'ana@example.com' : options.slackEmail,
    scope: options.scope ?? allScopes,
    accessOk: options.accessOk ?? true,
  }
  const fetcher = (async (url: string, init: RequestInit) => {
    const method = url.replace('https://slack.com/api/', '')
    const headers = new Headers(init.headers)
    calls.push({ method, auth: headers.get('authorization'), body: new URLSearchParams(String(init.body)) })
    const json =
      method === 'oauth.v2.access'
        ? slack.accessOk
          ? {
              ok: true,
              team: { id: 'T1' },
              authed_user: { id: 'U1', scope: slack.scope, access_token: 'xoxp-secret', token_type: 'user' },
            }
          : { ok: false, error: 'invalid_code' }
        : method === 'users.info'
          ? { ok: true, user: { id: 'U1', profile: slack.email ? { email: slack.email } : {} } }
          : method === 'auth.test'
            ? options.authTestOk === false
              ? { ok: false, error: 'invalid_auth' }
              : { ok: true, team_id: 'T1', user_id: 'UBOT' }
            : { ok: true, revoked: true }
    return new Response(JSON.stringify(json), { status: 200 })
  }) as unknown as typeof fetch
  const module = createSlackConnections({
    config: { clientId: 'client-1', clientSecret: 'client-secret' },
    botToken: 'xoxb-bot',
    baseUrl: 'https://people.example.com',
    stateSecret: secret,
    cipher,
    store,
    people: {
      async getPerson(id) {
        return id === ana ? { workEmail: 'Ana@Example.com' } : undefined
      },
    },
    sessions: {
      async viewer(token) {
        if (token === 'session-ana') return { personId: ana, roles: ['employee'] }
        if (token === 'session-bruno') return { personId: bruno, roles: ['employee'] }
        return undefined
      },
    },
    fetch: fetcher,
    now: () => NOW,
  })
  const app = new Hono()
  app.route('/auth/slack', module.authRoutes)
  const api = new Hono<AuthEnv>()
  api.use('*', async (c, next) => {
    const as = c.req.header('x-person') ?? ana
    c.set('viewer', { personId: as, roles: ['employee'] })
    await next()
  })
  api.route('/slack', module.api)
  app.route('/api', api)
  return { app, module, store, calls, cipher }
}

const cookie = (session: string, nonce?: string) =>
  [`${SESSION_COOKIE}=${session}`, nonce && `colmeia_slack_state=${nonce}`].filter(Boolean).join('; ')

const callback = (
  h: ReturnType<typeof setup>,
  query: Record<string, string>,
  headers: Record<string, string>,
) => h.app.request(`/auth/slack/callback?${new URLSearchParams(query)}`, { headers })

describe('connecting a personal Slack account', () => {
  let h: ReturnType<typeof setup>

  beforeEach(() => {
    h = setup()
  })

  it('sends the person to Slack with user scopes only and a state bound to them', async () => {
    const response = await h.app.request('/auth/slack/connect', {
      headers: { cookie: cookie('session-ana') },
    })
    expect(response.status).toBe(302)
    const url = new URL(response.headers.get('location') as string)
    expect(`${url.origin}${url.pathname}`).toBe('https://slack.com/oauth/v2/authorize')
    expect(url.searchParams.get('client_id')).toBe('client-1')
    expect(url.searchParams.get('user_scope')).toBe(
      'channels:history,channels:read,im:history,im:read,mpim:history,mpim:read',
    )
    expect(url.searchParams.has('scope')).toBe(false)
    expect(url.searchParams.get('redirect_uri')).toBe('https://people.example.com/auth/slack/callback')
    expect(url.searchParams.get('team')).toBe('T1')
    const nonce = /colmeia_slack_state=([^;]+)/.exec(response.headers.get('set-cookie') ?? '')?.[1]
    expect(nonce).toBeTruthy()
    const next = await callback(
      h,
      { code: 'code-1', state: url.searchParams.get('state') as string },
      { cookie: cookie('session-ana', nonce) },
    )
    expect(next.headers.get('location')).toBe('/me/slack?slack=connected')
  })

  it('looks the workspace up once and keeps the sign-in going when the lookup fails', async () => {
    await h.app.request('/auth/slack/connect', { headers: { cookie: cookie('session-ana') } })
    await h.app.request('/auth/slack/connect', { headers: { cookie: cookie('session-ana') } })
    expect(h.calls.filter((call) => call.method === 'auth.test')).toHaveLength(1)
    expect(h.calls.find((call) => call.method === 'auth.test')?.auth).toBe('Bearer xoxb-bot')

    const broken = setup({ authTestOk: false })
    const response = await broken.app.request('/auth/slack/connect', {
      headers: { cookie: cookie('session-ana') },
    })
    const url = new URL(response.headers.get('location') as string)
    expect(url.searchParams.has('team')).toBe(false)
    expect(url.searchParams.get('client_id')).toBe('client-1')
  })

  it('asks for the sign-in first when there is no session', async () => {
    const response = await h.app.request('/auth/slack/connect')
    expect(response.headers.get('location')).toBe(
      `/auth/google/start?return_to=${encodeURIComponent('/auth/slack/connect')}`,
    )
  })

  it('stores the token sealed and reports the connection without it', async () => {
    const state = signConnectState(secret, ana, 'nonce-1', NOW)
    const response = await callback(
      h,
      { code: 'code-1', state },
      { cookie: cookie('session-ana', 'nonce-1') },
    )
    expect(response.headers.get('location')).toBe('/me/slack?slack=connected')
    const exchange = h.calls.find((call) => call.method === 'oauth.v2.access')
    expect(exchange?.body.get('code')).toBe('code-1')
    expect(exchange?.body.get('redirect_uri')).toBe('https://people.example.com/auth/slack/callback')
    const lookup = h.calls.find((call) => call.method === 'users.info')
    expect(lookup?.auth).toBe('Bearer xoxb-bot')
    expect(lookup?.body.get('user')).toBe('U1')
    const row = h.store.rows[0]
    expect(row?.tokenCipher).not.toContain('xoxp-secret')
    expect(h.cipher.decrypt(row?.tokenCipher as string)).toBe('xoxp-secret')
    expect(row).toMatchObject({ personId: ana, slackUserId: 'U1', slackTeamId: 'T1' })

    const status = await h.app.request('/api/slack/connection')
    const body = (await status.json()) as Record<string, unknown>
    expect(body).toMatchObject({ available: true, connected: true, scopes: [...SLACK_USER_SCOPES] })
    expect(typeof body.connectedAt).toBe('string')
    expect(JSON.stringify(body)).not.toContain('xoxp')
    expect(await h.module.listConnected()).toEqual([
      { personId: ana, slackUserId: 'U1', token: 'xoxp-secret' },
    ])
  })

  it('refuses a Slack account whose e-mail is not the work e-mail, and revokes the token it got', async () => {
    h = setup({ slackEmail: 'someone.else@example.com' })
    const state = signConnectState(secret, ana, 'nonce-1', NOW)
    const response = await callback(
      h,
      { code: 'code-1', state },
      { cookie: cookie('session-ana', 'nonce-1') },
    )
    expect(response.headers.get('location')).toBe('/me/slack?slack=other_account')
    expect(h.store.rows).toHaveLength(0)
    const revoke = h.calls.find((call) => call.method === 'auth.revoke')
    expect(revoke?.auth).toBe('Bearer xoxp-secret')
  })

  it('refuses a Slack profile without an e-mail', async () => {
    h = setup({ slackEmail: null })
    const state = signConnectState(secret, ana, 'nonce-1', NOW)
    const response = await callback(
      h,
      { code: 'code-1', state },
      { cookie: cookie('session-ana', 'nonce-1') },
    )
    expect(response.headers.get('location')).toBe('/me/slack?slack=other_account')
    expect(h.store.rows).toHaveLength(0)
  })

  it('refuses when Slack did not grant every scope', async () => {
    h = setup({ scope: 'im:history,im:read,mpim:history,mpim:read' })
    const state = signConnectState(secret, ana, 'nonce-1', NOW)
    const response = await callback(
      h,
      { code: 'code-1', state },
      { cookie: cookie('session-ana', 'nonce-1') },
    )
    expect(response.headers.get('location')).toBe('/me/slack?slack=missing_scope')
    expect(h.store.rows).toHaveLength(0)
    expect(h.calls.some((call) => call.method === 'auth.revoke')).toBe(true)
  })

  it('fails closed when Slack rejects the code', async () => {
    h = setup({ accessOk: false })
    const state = signConnectState(secret, ana, 'nonce-1', NOW)
    const response = await callback(
      h,
      { code: 'code-1', state },
      { cookie: cookie('session-ana', 'nonce-1') },
    )
    expect(response.headers.get('location')).toBe('/me/slack?slack=oauth_failed')
    expect(h.store.rows).toHaveLength(0)
  })

  it('refuses a bad state, another person state, a missing cookie and an expired state', async () => {
    const good = signConnectState(secret, ana, 'nonce-1', NOW)
    const results = await Promise.all([
      callback(h, { code: 'c', state: 'garbage' }, { cookie: cookie('session-ana', 'nonce-1') }),
      callback(h, { code: 'c', state: good }, { cookie: cookie('session-bruno', 'nonce-1') }),
      callback(h, { code: 'c', state: good }, { cookie: cookie('session-ana') }),
      callback(h, { code: 'c', state: good }, { cookie: cookie('session-ana', 'nonce-2') }),
      callback(
        h,
        { code: 'c', state: signConnectState(secret, ana, 'nonce-1', NOW - 11 * 60 * 1000) },
        { cookie: cookie('session-ana', 'nonce-1') },
      ),
      callback(h, { state: good }, { cookie: cookie('session-ana', 'nonce-1') }),
    ])
    for (const response of results)
      expect(response.headers.get('location')).toBe('/me/slack?slack=invalid_state')
    expect(h.calls).toHaveLength(0)
    expect(h.store.rows).toHaveLength(0)
  })

  it('needs a session and reports a denial', async () => {
    const state = signConnectState(secret, ana, 'nonce-1', NOW)
    const anonymous = await callback(h, { code: 'c', state }, {})
    expect(anonymous.headers.get('location')).toBe('/me/slack?slack=sign_in_required')
    const denied = await callback(h, { error: 'access_denied' }, { cookie: cookie('session-ana') })
    expect(denied.headers.get('location')).toBe('/me/slack?slack=access_denied')
  })

  it('keeps one active row when the person connects again', async () => {
    for (const nonce of ['n1', 'n2']) {
      const state = signConnectState(secret, ana, nonce, NOW)
      await callback(h, { code: 'c', state }, { cookie: cookie('session-ana', nonce) })
    }
    expect(h.store.rows.filter((row) => !row.revokedAt)).toHaveLength(1)
    expect(h.store.rows).toHaveLength(2)
  })
})

describe('disconnecting', () => {
  it('revokes the token at Slack, marks the row revoked and wipes the token', async () => {
    const h = setup()
    const state = signConnectState(secret, ana, 'nonce-1', NOW)
    await callback(h, { code: 'c', state }, { cookie: cookie('session-ana', 'nonce-1') })
    const response = await h.app.request('/api/slack/connection', { method: 'DELETE' })
    expect(await response.json()).toEqual({ disconnected: true })
    const revoke = h.calls.find((call) => call.method === 'auth.revoke')
    expect(revoke?.auth).toBe('Bearer xoxp-secret')
    expect(h.store.rows[0]?.revokedAt).toBeInstanceOf(Date)
    expect(h.store.rows[0]?.tokenCipher).toBe('')
    const status = await h.app.request('/api/slack/connection')
    expect(await status.json()).toMatchObject({ connected: false, connectedAt: null, scopes: [] })
    expect(await h.module.listConnected()).toEqual([])
  })

  it('wipes the token even when Slack refuses the revoke', async () => {
    const h = setup()
    const state = signConnectState(secret, ana, 'nonce-1', NOW)
    await callback(h, { code: 'c', state }, { cookie: cookie('session-ana', 'nonce-1') })
    const failing = createSlackConnections({
      config: { clientId: 'client-1', clientSecret: 'client-secret' },
      botToken: 'xoxb-bot',
      baseUrl: 'https://people.example.com',
      stateSecret: secret,
      cipher: h.cipher,
      store: h.store,
      people: {
        async getPerson() {
          return undefined
        },
      },
      sessions: {
        async viewer() {
          return undefined
        },
      },
      fetch: (async () =>
        new Response(JSON.stringify({ ok: false, error: 'token_revoked' }), {
          status: 200,
        })) as unknown as typeof fetch,
    })
    const api = new Hono<AuthEnv>()
    api.use('*', async (c, next) => {
      c.set('viewer', { personId: ana, roles: ['employee'] })
      await next()
    })
    api.route('/slack', failing.api)
    const response = await api.request('/slack/connection', { method: 'DELETE' })
    expect(await response.json()).toEqual({ disconnected: true })
    expect(h.store.rows[0]?.tokenCipher).toBe('')
  })

  it('answers that nothing was connected', async () => {
    const h = setup()
    const response = await h.app.request('/api/slack/connection', {
      method: 'DELETE',
      headers: { 'x-person': bruno },
    })
    expect(await response.json()).toEqual({ disconnected: false })
    expect(h.calls).toHaveLength(0)
  })
})

describe('without a Slack client', () => {
  it('answers unavailable and 404 on the connect routes', async () => {
    const module = createUnavailableSlackConnections()
    const app = new Hono()
    app.route('/auth/slack', module.authRoutes)
    const api = new Hono<AuthEnv>()
    api.route('/slack', module.api)
    app.route('/api', api)
    expect(await (await app.request('/api/slack/connection')).json()).toMatchObject({
      available: false,
      connected: false,
    })
    expect((await app.request('/auth/slack/connect')).status).toBe(404)
    expect((await app.request('/auth/slack/callback?code=x')).status).toBe(404)
    expect((await app.request('/api/slack/connection', { method: 'DELETE' })).status).toBe(404)
    expect(await module.listConnected()).toEqual([])
  })
})

describe('the one-time notice about the climate themes', () => {
  it('goes only when the flag says so, once per connected person, by first name and with a link to Meu Slack', async () => {
    expect(climateNoticeEnabled({})).toBe(false)
    expect(climateNoticeEnabled({ SLACK_CLIMATE_NOTICE: 'on' })).toBe(false)
    expect(climateNoticeEnabled({ SLACK_CLIMATE_NOTICE: 'send' })).toBe(true)
    const notices = createMemorySlackClimateNotices()
    const sent: { user: string; text: string }[] = []
    let failed = false
    const deps = {
      connected: async () => [
        { personId: ana, slackUserId: 'U1' },
        { personId: bruno, slackUserId: 'U2' },
      ],
      notices,
      direct: {
        async direct(userId: string, message: { text: string }) {
          if (userId === 'U2' && !failed) {
            failed = true
            throw new Error('slack is down')
          }
          sent.push({ user: userId, text: message.text })
          return { channel: 'D1', ts: '1' }
        },
      },
      people: {
        async getPerson(id: string) {
          return id === ana ? { name: 'Ana Ribeiro', preferredName: null } : undefined
        },
      },
      baseUrl: 'https://people.example.com/',
    }
    expect(await sendClimateNotice(deps)).toEqual({ sent: 1, failed: 1 })
    expect(await sendClimateNotice(deps)).toEqual({ sent: 1, failed: 0 })
    expect(await sendClimateNotice(deps)).toEqual({ sent: 0, failed: 0 })
    expect(sent.map((item) => item.user)).toEqual(['U1', 'U2'])
    expect(sent[0]?.text).toMatch(/^Oi, Ana\. /)
    expect(sent[1]?.text).toMatch(/^Oi\. /)
    for (const { text } of sent) {
      expect(text).toContain('https://people.example.com/me/slack')
      expect(text).toContain('sem nome e sem citação')
      expect(text).not.toContain('!')
      expect(text).not.toContain('escolh')
    }
  })
})
