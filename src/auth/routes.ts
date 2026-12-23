import { randomUUID } from 'node:crypto'
import { type Context, Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import type { Config } from '../config.js'
import type { CoreStore } from '../core/store.js'
import {
  APP_CREDENTIAL_MAX_BYTES,
  APP_SIGN_IN_PATH,
  appSignInEnabled,
  verifyAppCredential,
} from './app-credential.js'
import { googleEnabled, type IdTokenClaims, IdTokenError, type Jwk, verifyIdToken } from './google.js'
import { clearSessionCookies, SESSION_COOKIE, sessionToken } from './middleware.js'
import type { SessionStore } from './sessions.js'
import { newNonce, sameNonce, signState, verifyState } from './state.js'

const STATE_COOKIE = 'colmeia_google_state'
const RETURN_COOKIE = 'colmeia_return_to'

export function safeReturnPath(value: string | undefined): string | undefined {
  if (!value || value.length > 4000 || !value.startsWith('/') || value.startsWith('//')) return undefined
  if (value.includes('\\') || [...value].some((char) => char.charCodeAt(0) < 32)) return undefined
  return value
}

export type AuthDeps = {
  config: Config
  core: CoreStore
  sessions: SessionStore
  fetch?: typeof fetch
  now?: () => number
}

export function authRoutes({
  config,
  core,
  sessions,
  fetch: request = fetch,
  now = Date.now,
}: AuthDeps): Hono {
  const app = new Hono()
  const google = config.google
  const baseUrl = config.baseUrl.replace(/\/$/, '')
  const redirectUri = `${baseUrl}${google.callbackPath}`
  const secure = baseUrl.startsWith('https://')
  const secret = config.sessionSecret
  const enabled = () => googleEnabled(google) && Boolean(secret)
  const fail = (code: string) => `/?auth_error=${encodeURIComponent(code)}`

  const startSession = async (c: Context, claims: IdTokenClaims): Promise<string | undefined> => {
    const email = (claims.email as string).toLowerCase()
    const known = (await core.listPeople()).find((candidate) => candidate.workEmail.toLowerCase() === email)
    if (known?.status === 'offboarded') return 'not_registered'
    const roles = known ? ((await sessions.viewerOf(known.id))?.roles ?? []) : []
    if (!sessions.admits(email, [...roles, ...(config.roleGrants[email] ?? [])])) return 'not_open_yet'
    const person =
      known ??
      (await core.upsertPerson({
        id: randomUUID(),
        name: claims.name?.trim() || email,
        preferredName: null,
        workEmail: email,
        positionId: null,
        teamId: null,
        leaderId: null,
        status: 'active',
        startDate: null,
        endDate: null,
      }))
    for (const role of config.roleGrants[email] ?? []) await sessions.grantRole(person.id, role)
    const session = await sessions.create(person.id)
    setCookie(c, SESSION_COOKIE, session.token, {
      httpOnly: true,
      secure,
      sameSite: 'Lax',
      path: '/',
      expires: session.expiresAt,
    })
    return undefined
  }

  const refusal = (error: unknown): string => {
    if (error instanceof IdTokenError) {
      console.error('google sign-in rejected', error.code)
      return error.code === 'domain_not_allowed' ? 'domain_not_allowed' : 'invalid_token'
    }
    console.error('google sign-in failed', error instanceof Error ? error.message : 'unknown error')
    return 'oauth_failed'
  }

  app.get('/auth/google/start', (c) => {
    if (!enabled()) return c.json({ error: 'google_sign_in_not_configured' }, 503)
    const nonce = newNonce()
    setCookie(c, STATE_COOKIE, nonce, { httpOnly: true, secure, sameSite: 'Lax', path: '/', maxAge: 600 })
    const returnTo = safeReturnPath(c.req.query('return_to'))
    if (returnTo)
      setCookie(c, RETURN_COOKIE, returnTo, {
        httpOnly: true,
        secure,
        sameSite: 'Lax',
        path: '/',
        maxAge: 600,
      })
    else deleteCookie(c, RETURN_COOKIE, { path: '/' })
    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth')
    url.searchParams.set('client_id', google.clientId as string)
    url.searchParams.set('redirect_uri', redirectUri)
    url.searchParams.set('response_type', 'code')
    url.searchParams.set('scope', 'openid email profile')
    url.searchParams.set('state', signState(secret as string, nonce, now()))
    url.searchParams.set('nonce', nonce)
    url.searchParams.set('prompt', 'select_account')
    if (google.allowedDomains.length === 1) url.searchParams.set('hd', google.allowedDomains[0] as string)
    return c.redirect(url.toString())
  })

  app.get(google.callbackPath, async (c) => {
    if (!enabled()) return c.json({ error: 'google_sign_in_not_configured' }, 503)
    const code = c.req.query('code')
    const state = c.req.query('state')
    const cookieNonce = getCookie(c, STATE_COOKIE)
    const returnTo = safeReturnPath(getCookie(c, RETURN_COOKIE))
    deleteCookie(c, STATE_COOKIE, { path: '/' })
    deleteCookie(c, RETURN_COOKIE, { path: '/' })
    if (c.req.query('error')) return c.redirect(fail('access_denied'))
    const nonce = state ? verifyState(secret as string, state, now()) : undefined
    if (!code || !nonce || !sameNonce(nonce, cookieNonce)) return c.redirect(fail('invalid_state'))

    try {
      const tokenResponse = await request('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: google.clientId as string,
          client_secret: google.clientSecret as string,
          redirect_uri: redirectUri,
          grant_type: 'authorization_code',
        }),
      })
      const tokens = (await tokenResponse.json()) as { id_token?: string }
      if (!tokenResponse.ok || !tokens.id_token) return c.redirect(fail('oauth_failed'))
      const keysResponse = await request('https://www.googleapis.com/oauth2/v3/certs')
      const { keys } = (await keysResponse.json()) as { keys?: Jwk[] }
      const claims = verifyIdToken(tokens.id_token, {
        keys: keys ?? [],
        clientId: google.clientId as string,
        allowedDomains: google.allowedDomains,
        nowSeconds: Math.floor(now() / 1000),
        nonce,
      })
      const refused = await startSession(c, claims)
      return c.redirect(refused ? fail(refused) : (returnTo ?? '/'))
    } catch (error) {
      return c.redirect(fail(refusal(error)))
    }
  })

  app.post(APP_SIGN_IN_PATH, bodyLimit({ maxSize: APP_CREDENTIAL_MAX_BYTES }), async (c) => {
    if (!appSignInEnabled(google)) return c.json({ error: 'app_sign_in_not_configured' }, 503)
    const form = await c.req.parseBody()
    const credential = typeof form.credential === 'string' ? form.credential : ''
    const returnTo = safeReturnPath(typeof form.return_to === 'string' ? form.return_to : undefined)
    try {
      const claims = await verifyAppCredential(credential, { google, request, nowMs: now() })
      const refused = await startSession(c, claims)
      return c.redirect(refused ? fail(refused) : (returnTo ?? '/'), 303)
    } catch (error) {
      return c.redirect(fail(refusal(error)), 303)
    }
  })

  app.post('/auth/sign-out', async (c) => {
    await sessions.revoke(sessionToken(c))
    clearSessionCookies(c)
    return c.body(null, 204)
  })

  return app
}
