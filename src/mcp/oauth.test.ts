import { describe, expect, it } from 'vitest'
import { people } from '../core/fixtures.js'
import type { Viewer } from '../core/types.js'
import { allowedRedirectUri, createOAuthRoutes } from './oauth.js'
import { createInMemoryOAuthStore } from './store.js'
import { approve, authorizeQuery, exchange, hiddenFields, pkcePair, registerClient } from './testing.js'

const base = 'https://people.example.com'
const redirectUri = 'http://localhost:33418/callback'
const cookie = 'colmeia_session=session-ana'

function setup(options: { offboarded?: string[] } = {}) {
  let clock = 1_800_000_000_000
  const now = () => clock
  const store = createInMemoryOAuthStore(now)
  const viewer: Viewer = { personId: people.analyst, roles: ['employee'] }
  const app = createOAuthRoutes({
    baseUrl: `${base}/`,
    secret: 's'.repeat(32),
    store,
    now,
    sessions: {
      viewer: async (token) => (token === 'session-ana' ? viewer : undefined),
      viewerOf: async (id) =>
        options.offboarded?.includes(id) ? undefined : { personId: id, roles: ['employee'] },
    },
    people: { getPerson: async () => ({ name: 'Ana Exemplo', preferredName: 'Ana' }) },
  })
  return { app, store, advance: (ms: number) => (clock += ms) }
}

async function codeFor(app: ReturnType<typeof setup>['app'], challenge: string) {
  const clientId = await registerClient(app, redirectUri)
  const answer = await approve(
    app,
    authorizeQuery({ clientId, redirectUri, challenge, resource: `${base}/mcp` }),
    cookie,
  )
  const location = new URL(answer.headers.get('location') as string)
  return { clientId, answer, location, code: location.searchParams.get('code') as string }
}

describe('MCP authorization server', () => {
  it('publishes the resource and the authorization server metadata', async () => {
    const { app } = setup()
    const resource = await (await app.request('/.well-known/oauth-protected-resource/mcp')).json()
    expect(resource).toMatchObject({ resource: `${base}/mcp`, authorization_servers: [base] })
    const server = await (await app.request('/.well-known/oauth-authorization-server')).json()
    expect(server).toMatchObject({
      issuer: base,
      authorization_endpoint: `${base}/oauth/authorize`,
      token_endpoint: `${base}/oauth/token`,
      registration_endpoint: `${base}/oauth/register`,
      code_challenge_methods_supported: ['S256'],
    })
  })

  it.each([
    ['https://claude.ai/api/mcp/auth_callback', true],
    ['http://localhost:4000/callback', true],
    ['http://127.0.0.1/callback', true],
    ['http://evil.example.com/callback', false],
    ['https://user:pass@claude.ai/callback', false],
    ['https://claude.ai/callback#frag', false],
    ['javascript:alert(1)', false],
    ['not a url', false],
  ])('accepts %s as a redirect: %s', (uri, allowed) => {
    expect(allowedRedirectUri(uri)).toBe(allowed)
  })

  it('registers public clients and refuses unsafe redirects', async () => {
    const { app } = setup()
    const ok = await app.request('/oauth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ client_name: 'Claude Code', redirect_uris: [redirectUri] }),
    })
    expect(ok.status).toBe(201)
    expect(await ok.json()).toMatchObject({
      token_endpoint_auth_method: 'none',
      redirect_uris: [redirectUri],
    })
    const bad = await app.request('/oauth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ redirect_uris: ['http://evil.example.com/cb'] }),
    })
    expect(bad.status).toBe(400)
    expect(await bad.json()).toMatchObject({ error: 'invalid_redirect_uri' })
  })

  it('never redirects to an address the client did not register', async () => {
    const { app } = setup()
    const { challenge } = pkcePair()
    const clientId = await registerClient(app, redirectUri)
    const other = await app.request(
      `/oauth/authorize?${authorizeQuery({ clientId, redirectUri: 'http://localhost:9/other', challenge })}`,
      { headers: { cookie } },
    )
    expect(other.status).toBe(400)
    expect(other.headers.get('location')).toBeNull()
    const unknown = await app.request(
      `/oauth/authorize?${authorizeQuery({ clientId: 'mcp_client_unknown', redirectUri, challenge })}`,
    )
    expect(unknown.status).toBe(400)
  })

  it('sends a person without a session to the Google sign-in and back', async () => {
    const { app } = setup()
    const { challenge } = pkcePair()
    const clientId = await registerClient(app, redirectUri)
    const query = authorizeQuery({ clientId, redirectUri, challenge })
    const answer = await app.request(`/oauth/authorize?${query}`)
    const location = new URL(answer.headers.get('location') as string, base)
    expect(location.pathname).toBe('/auth/google/start')
    expect(location.searchParams.get('return_to')).toBe(`/oauth/authorize?${query}`)
  })

  it('asks for consent naming the client and where it returns', async () => {
    const { app } = setup()
    const { challenge } = pkcePair()
    const clientId = await registerClient(app, redirectUri, 'Assistente <b>X</b>')
    const page = await app.request(
      `/oauth/authorize?${authorizeQuery({ clientId, redirectUri, challenge })}`,
      {
        headers: { cookie },
      },
    )
    const html = await page.text()
    expect(page.status).toBe(200)
    expect(page.headers.get('x-frame-options')).toBe('DENY')
    expect(page.headers.get('content-security-policy')).toContain(
      "form-action 'self' http://localhost:33418; frame-ancestors 'none'",
    )
    expect(html).toContain('Assistente &#60;b&#62;X&#60;/b&#62; quer usar a Colmeia em seu nome')
    expect(html).toContain('localhost:33418')
    expect(html).toContain('Ana')
    expect(hiddenFields(html).consent).toBeTruthy()
  })

  it.each([
    [{ code_challenge_method: 'plain' }, 'invalid_request'],
    [{ code_challenge: 'short' }, 'invalid_request'],
    [{ response_type: 'token' }, 'unsupported_response_type'],
    [{ resource: 'https://other.example.com/mcp' }, 'invalid_target'],
  ])('answers the client with an error for %o', async (extra, error) => {
    const { app } = setup()
    const { challenge } = pkcePair()
    const clientId = await registerClient(app, redirectUri)
    const answer = await app.request(
      `/oauth/authorize?${authorizeQuery({ clientId, redirectUri, challenge, extra })}`,
      { headers: { cookie } },
    )
    const location = new URL(answer.headers.get('location') as string)
    expect(location.origin + location.pathname).toBe(redirectUri)
    expect(location.searchParams.get('error')).toBe(error)
    expect(location.searchParams.get('state')).toBe('state-1')
  })

  it('issues tokens for an approved code once, with PKCE', async () => {
    const { app } = setup()
    const { verifier, challenge } = pkcePair()
    const { clientId, answer, location, code } = await codeFor(app, challenge)
    expect(answer.status).toBe(303)
    expect(location.searchParams.get('state')).toBe('state-1')
    expect(location.searchParams.get('iss')).toBe(base)
    const params = { grant_type: 'authorization_code', code, client_id: clientId, redirect_uri: redirectUri }
    const wrong = await exchange(app, { ...params, code_verifier: pkcePair().verifier })
    expect(wrong.status).toBe(400)
    expect(await wrong.json()).toEqual({ error: 'invalid_grant' })
    const second = await codeFor(app, challenge)
    const ok = await exchange(app, {
      ...params,
      code: second.code,
      client_id: second.clientId,
      code_verifier: verifier,
      resource: `${base}/mcp`,
    })
    expect(ok.status).toBe(200)
    expect(ok.headers.get('cache-control')).toBe('no-store')
    const tokens = (await ok.json()) as Record<string, unknown>
    expect(tokens).toMatchObject({ token_type: 'Bearer', expires_in: 3600, scope: 'colmeia' })
    expect(String(tokens.access_token)).toMatch(/^mcp_at_/)
    const replay = await exchange(app, {
      ...params,
      code: second.code,
      client_id: second.clientId,
      code_verifier: verifier,
    })
    expect(await replay.json()).toEqual({ error: 'invalid_grant' })
  })

  it('refuses a code after it expires or from another client', async () => {
    const { app, advance } = setup()
    const { verifier, challenge } = pkcePair()
    const first = await codeFor(app, challenge)
    const other = await registerClient(app, redirectUri)
    const stolen = await exchange(app, {
      grant_type: 'authorization_code',
      code: first.code,
      client_id: other,
      redirect_uri: redirectUri,
      code_verifier: verifier,
    })
    expect(await stolen.json()).toEqual({ error: 'invalid_grant' })
    const late = await codeFor(app, challenge)
    advance(6 * 60 * 1000)
    const expired = await exchange(app, {
      grant_type: 'authorization_code',
      code: late.code,
      client_id: late.clientId,
      redirect_uri: redirectUri,
      code_verifier: verifier,
    })
    expect(await expired.json()).toEqual({ error: 'invalid_grant' })
  })

  it('rotates refresh tokens and revokes them', async () => {
    const { app, store } = setup()
    const { verifier, challenge } = pkcePair()
    const { clientId, code } = await codeFor(app, challenge)
    const first = (await (
      await exchange(app, {
        grant_type: 'authorization_code',
        code,
        client_id: clientId,
        redirect_uri: redirectUri,
        code_verifier: verifier,
      })
    ).json()) as { refresh_token: string; access_token: string }
    const refreshed = await exchange(app, {
      grant_type: 'refresh_token',
      refresh_token: first.refresh_token,
      client_id: clientId,
    })
    const second = (await refreshed.json()) as { refresh_token: string; access_token: string }
    expect(second.refresh_token).not.toBe(first.refresh_token)
    const reused = await exchange(app, {
      grant_type: 'refresh_token',
      refresh_token: first.refresh_token,
      client_id: clientId,
    })
    expect(await reused.json()).toEqual({ error: 'invalid_grant' })
    expect(await store.find('access', second.access_token)).toBeTruthy()
    await app.request('/oauth/revoke', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: second.access_token }).toString(),
    })
    expect(await store.find('access', second.access_token)).toBeUndefined()
  })

  it('does not issue tokens for someone who left', async () => {
    const { app } = setup({ offboarded: [people.analyst] })
    const { verifier, challenge } = pkcePair()
    const { clientId, code } = await codeFor(app, challenge)
    const answer = await exchange(app, {
      grant_type: 'authorization_code',
      code,
      client_id: clientId,
      redirect_uri: redirectUri,
      code_verifier: verifier,
    })
    expect(await answer.json()).toEqual({ error: 'invalid_grant' })
  })

  it('returns access_denied when the person cancels', async () => {
    const { app } = setup()
    const { challenge } = pkcePair()
    const clientId = await registerClient(app, redirectUri)
    const answer = await approve(app, authorizeQuery({ clientId, redirectUri, challenge }), cookie, 'deny')
    const location = new URL(answer.headers.get('location') as string)
    expect(location.searchParams.get('error')).toBe('access_denied')
    expect(location.searchParams.get('code')).toBeNull()
  })

  it('refuses a consent that was not shown for this request or this person', async () => {
    const { app } = setup()
    const { challenge } = pkcePair()
    const clientId = await registerClient(app, redirectUri)
    const page = await app.request(
      `/oauth/authorize?${authorizeQuery({ clientId, redirectUri, challenge })}`,
      {
        headers: { cookie },
      },
    )
    const fields = hiddenFields(await page.text())
    const post = (body: Record<string, string>, headers: Record<string, string> = { cookie }) =>
      app.request('/oauth/authorize', {
        method: 'POST',
        headers: { ...headers, 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(body).toString(),
      })
    const swapped = await post({ ...fields, code_challenge: pkcePair().challenge, decision: 'allow' })
    expect(swapped.status).toBe(400)
    const noSession = await post({ ...fields, decision: 'allow' }, {})
    expect(noSession.status).toBe(400)
  })
})
