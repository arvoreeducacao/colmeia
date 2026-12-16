import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { type Context, Hono } from 'hono'
import { getCookie } from 'hono/cookie'
import { z } from 'zod'
import { SESSION_COOKIE } from '../auth/middleware.js'
import type { Viewer } from '../core/types.js'
import { errorMessages, renderConsentPage, renderErrorPage } from './consent-page.js'
import type { Grant, McpClient, OAuthStore } from './store.js'

export const mcpScope = 'enxame'
export const accessTokenTtlMs = 60 * 60 * 1000
export const refreshTokenTtlMs = 30 * 24 * 60 * 60 * 1000
export const codeTtlMs = 5 * 60 * 1000
const consentTtlMs = 10 * 60 * 1000

export type OAuthViewers = {
  viewer(sessionToken: string | undefined): Promise<Viewer | undefined>
  viewerOf(personId: string): Promise<Viewer | undefined>
}

export type OAuthPeople = {
  getPerson(id: string): Promise<{ name: string; preferredName: string | null } | undefined>
}

export type OAuthDeps = {
  baseUrl: string
  secret: string
  store: OAuthStore
  sessions: OAuthViewers
  people: OAuthPeople
  now?: () => number
}

export function mcpUrls(baseUrl: string) {
  const base = baseUrl.replace(/\/$/, '')
  return {
    base,
    resource: `${base}/mcp`,
    resourceMetadata: `${base}/.well-known/oauth-protected-resource/mcp`,
  }
}

const loopbackHosts = new Set(['localhost', '127.0.0.1', '[::1]'])

export function allowedRedirectUri(value: string): boolean {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return false
  }
  if (url.hash || url.username || url.password) return false
  if (url.protocol === 'https:') return true
  return url.protocol === 'http:' && loopbackHosts.has(url.hostname)
}

const registrationSchema = z.object({
  redirect_uris: z.array(z.string().max(2000)).min(1).max(10),
  client_name: z.string().trim().min(1).max(100).optional(),
})

const authorizeSchema = z.object({
  response_type: z.string().max(50).optional(),
  client_id: z.string().min(1).max(100),
  redirect_uri: z.string().min(1).max(2000),
  code_challenge: z.string().max(200).optional(),
  code_challenge_method: z.string().max(20).optional(),
  state: z.string().max(2000).optional(),
  resource: z.string().max(2000).optional(),
})

type AuthorizeRequest = z.infer<typeof authorizeSchema>

const codeChallengePattern = /^[A-Za-z0-9_-]{43,128}$/
const codeVerifierPattern = /^[A-Za-z0-9._~-]{43,128}$/

const pkceChallenge = (verifier: string) => createHash('sha256').update(verifier).digest('base64url')

function sameText(left: string, right: string): boolean {
  const a = Buffer.from(left)
  const b = Buffer.from(right)
  return a.length === b.length && timingSafeEqual(a, b)
}

function withParams(uri: string, params: Record<string, string | undefined>): string {
  const url = new URL(uri)
  for (const [name, value] of Object.entries(params))
    if (value !== undefined) url.searchParams.set(name, value)
  return url.toString()
}

async function formOrJson(c: Context): Promise<Record<string, unknown>> {
  const type = c.req.header('content-type') ?? ''
  if (type.includes('application/json')) {
    const body = await c.req.json().catch(() => null)
    return body && typeof body === 'object' ? (body as Record<string, unknown>) : {}
  }
  const body = await c.req.parseBody().catch(() => ({}))
  return body as Record<string, unknown>
}

const text = (value: unknown) => (typeof value === 'string' ? value : undefined)

const noStore = (c: Context) => {
  c.header('Cache-Control', 'no-store')
  c.header('Pragma', 'no-cache')
}

export function createOAuthRoutes(deps: OAuthDeps): Hono {
  const app = new Hono()
  const now = deps.now ?? Date.now
  const urls = mcpUrls(deps.baseUrl)
  const resources = new Set([urls.resource, `${urls.resource}/`, urls.base, `${urls.base}/`])

  const consentToken = (viewer: Viewer, request: AuthorizeRequest, expiresAt: number) => {
    const body = [
      'consent',
      viewer.personId,
      request.client_id,
      request.redirect_uri,
      request.code_challenge ?? '',
      request.state ?? '',
      request.resource ?? '',
      expiresAt,
    ].join('\n')
    return `${expiresAt}.${createHmac('sha256', deps.secret).update(body).digest('base64url')}`
  }

  const validConsent = (viewer: Viewer, request: AuthorizeRequest, token: string | undefined) => {
    const [expires] = (token ?? '').split('.')
    const expiresAt = Number(expires)
    if (!token || !Number.isFinite(expiresAt) || expiresAt < now()) return false
    return sameText(token, consentToken(viewer, request, expiresAt))
  }

  const resourceMetadata = (c: Context) =>
    c.json({
      resource: urls.resource,
      authorization_servers: [urls.base],
      scopes_supported: [mcpScope],
      bearer_methods_supported: ['header'],
      resource_name: 'Enxame',
    })

  app.get('/.well-known/oauth-protected-resource', resourceMetadata)
  app.get('/.well-known/oauth-protected-resource/mcp', resourceMetadata)

  app.get('/.well-known/oauth-authorization-server', (c) =>
    c.json({
      issuer: urls.base,
      authorization_endpoint: `${urls.base}/oauth/authorize`,
      token_endpoint: `${urls.base}/oauth/token`,
      registration_endpoint: `${urls.base}/oauth/register`,
      revocation_endpoint: `${urls.base}/oauth/revoke`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      revocation_endpoint_auth_methods_supported: ['none'],
      scopes_supported: [mcpScope],
      authorization_response_iss_parameter_supported: true,
    }),
  )

  app.post('/oauth/register', async (c) => {
    const parsed = registrationSchema.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return c.json({ error: 'invalid_client_metadata' }, 400)
    const redirectUris = [...new Set(parsed.data.redirect_uris)]
    if (!redirectUris.every(allowedRedirectUri))
      return c.json(
        {
          error: 'invalid_redirect_uri',
          error_description: 'redirect URIs must be https or a loopback address',
        },
        400,
      )
    const client = await deps.store.addClient({ name: parsed.data.client_name ?? 'MCP client', redirectUris })
    noStore(c)
    return c.json(
      {
        client_id: client.id,
        client_id_issued_at: Math.floor(new Date(client.createdAt).getTime() / 1000),
        client_name: client.name,
        redirect_uris: client.redirectUris,
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        token_endpoint_auth_method: 'none',
        scope: mcpScope,
      },
      201,
    )
  })

  type Checked =
    | { kind: 'page'; status: 400; message: string }
    | { kind: 'redirect'; to: string }
    | { kind: 'ok'; client: McpClient; request: AuthorizeRequest }

  const check = async (raw: Record<string, unknown>): Promise<Checked> => {
    const parsed = authorizeSchema.safeParse(raw)
    const client = parsed.success ? await deps.store.getClient(parsed.data.client_id) : undefined
    if (!parsed.success || !client?.redirectUris.includes(parsed.data.redirect_uri))
      return { kind: 'page', status: 400, message: errorMessages.unknownClient }
    const request = parsed.data
    const fail = (error: string) => ({
      kind: 'redirect' as const,
      to: withParams(request.redirect_uri, { error, state: request.state, iss: urls.base }),
    })
    if (request.response_type !== 'code') return fail('unsupported_response_type')
    if (!request.code_challenge || !codeChallengePattern.test(request.code_challenge))
      return fail('invalid_request')
    if (request.code_challenge_method !== 'S256') return fail('invalid_request')
    if (request.resource !== undefined && !resources.has(request.resource)) return fail('invalid_target')
    return { kind: 'ok', client, request }
  }

  const page = (c: Context, html: string, status: 200 | 400 | 401 = 200, returnTo?: string) => {
    const formAction = returnTo ? `'self' ${new URL(returnTo).origin}` : "'self'"
    c.header('X-Frame-Options', 'DENY')
    c.header(
      'Content-Security-Policy',
      `default-src 'none'; style-src 'unsafe-inline'; form-action ${formAction}; frame-ancestors 'none'`,
    )
    c.header('Referrer-Policy', 'no-referrer')
    noStore(c)
    return c.html(html, status)
  }

  app.get('/oauth/authorize', async (c) => {
    const checked = await check(c.req.query())
    if (checked.kind === 'page') return page(c, renderErrorPage(checked.message), checked.status)
    if (checked.kind === 'redirect') return c.redirect(checked.to)
    const viewer = await deps.sessions.viewer(getCookie(c, SESSION_COOKIE))
    if (!viewer) {
      const back = `/oauth/authorize?${new URL(c.req.url).searchParams.toString()}`
      return c.redirect(`/auth/google/start?return_to=${encodeURIComponent(back)}`)
    }
    const person = await deps.people.getPerson(viewer.personId)
    const { request, client } = checked
    const fields: Record<string, string> = {
      response_type: 'code',
      client_id: request.client_id,
      redirect_uri: request.redirect_uri,
      code_challenge: request.code_challenge ?? '',
      code_challenge_method: 'S256',
      consent: consentToken(viewer, request, now() + consentTtlMs),
    }
    if (request.state !== undefined) fields.state = request.state
    if (request.resource !== undefined) fields.resource = request.resource
    return page(
      c,
      renderConsentPage({
        clientName: client.name,
        redirectHost: new URL(request.redirect_uri).host,
        personName: person ? (person.preferredName ?? person.name) : '',
        fields,
      }),
      200,
      request.redirect_uri,
    )
  })

  app.post('/oauth/authorize', async (c) => {
    const body = await c.req.parseBody().catch(() => ({}) as Record<string, unknown>)
    const checked = await check(body)
    if (checked.kind === 'page') return page(c, renderErrorPage(checked.message), checked.status)
    if (checked.kind === 'redirect') return c.redirect(checked.to, 303)
    const { request, client } = checked
    const viewer = await deps.sessions.viewer(getCookie(c, SESSION_COOKIE))
    if (!viewer || !validConsent(viewer, request, text(body.consent)))
      return page(c, renderErrorPage(errorMessages.expired), 400)
    if (body.decision !== 'allow')
      return c.redirect(
        withParams(request.redirect_uri, { error: 'access_denied', state: request.state, iss: urls.base }),
        303,
      )
    const code = await deps.store.issue(
      'code',
      {
        clientId: client.id,
        personId: viewer.personId,
        scope: mcpScope,
        redirectUri: request.redirect_uri,
        codeChallenge: request.code_challenge,
      },
      codeTtlMs,
    )
    return c.redirect(withParams(request.redirect_uri, { code, state: request.state, iss: urls.base }), 303)
  })

  const tokens = async (grant: Pick<Grant, 'clientId' | 'personId'>) => {
    const input = { clientId: grant.clientId, personId: grant.personId, scope: mcpScope }
    const [accessToken, refreshToken] = await Promise.all([
      deps.store.issue('access', input, accessTokenTtlMs),
      deps.store.issue('refresh', input, refreshTokenTtlMs),
    ])
    return {
      access_token: accessToken,
      token_type: 'Bearer',
      expires_in: Math.floor(accessTokenTtlMs / 1000),
      refresh_token: refreshToken,
      scope: mcpScope,
    }
  }

  app.post('/oauth/token', async (c) => {
    noStore(c)
    const body = await formOrJson(c)
    const fail = (error: string, status: 400 | 401 = 400) => c.json({ error }, status)
    const clientId = text(body.client_id)
    const resource = text(body.resource)
    if (resource !== undefined && !resources.has(resource)) return fail('invalid_target')
    const grantType = text(body.grant_type)
    if (grantType !== 'authorization_code' && grantType !== 'refresh_token')
      return fail('unsupported_grant_type')
    if (!clientId || !(await deps.store.getClient(clientId))) return fail('invalid_client', 401)
    if (grantType === 'authorization_code') {
      const code = text(body.code)
      const verifier = text(body.code_verifier)
      if (!code || !verifier || !codeVerifierPattern.test(verifier)) return fail('invalid_request')
      const grant = await deps.store.take('code', code)
      if (
        !grant ||
        grant.clientId !== clientId ||
        grant.redirectUri !== text(body.redirect_uri) ||
        !grant.codeChallenge ||
        !sameText(pkceChallenge(verifier), grant.codeChallenge)
      )
        return fail('invalid_grant')
      if (!(await deps.sessions.viewerOf(grant.personId))) return fail('invalid_grant')
      return c.json(await tokens(grant))
    }
    const refreshToken = text(body.refresh_token)
    if (!refreshToken) return fail('invalid_request')
    const grant = await deps.store.take('refresh', refreshToken)
    if (!grant || grant.clientId !== clientId) return fail('invalid_grant')
    if (!(await deps.sessions.viewerOf(grant.personId))) return fail('invalid_grant')
    return c.json(await tokens(grant))
  })

  app.post('/oauth/revoke', async (c) => {
    const token = text((await formOrJson(c)).token)
    if (token) await deps.store.revoke(token)
    return c.body(null, 200)
  })

  return app
}

export type BearerResult = { viewer: Viewer } | { error: 'missing' | 'invalid' }

export async function viewerFromBearer(
  header: string | undefined,
  store: OAuthStore,
  sessions: OAuthViewers,
): Promise<BearerResult> {
  const match = /^Bearer\s+(\S+)$/i.exec(header ?? '')
  if (!match?.[1]) return { error: 'missing' }
  const grant = await store.find('access', match[1])
  const viewer = grant ? await sessions.viewerOf(grant.personId) : undefined
  return viewer ? { viewer } : { error: 'invalid' }
}
