import { Hono } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { z } from 'zod'
import { type AuthEnv, sessionToken } from '../../auth/middleware.js'
import { newNonce, sameNonce } from '../../auth/state.js'
import type { Viewer } from '../../core/types.js'
import type { TokenCipher } from '../../recruiting/channels/token-cipher.js'
import { callSlack, createSlackWebApi, SlackApiError } from '../web-api.js'
import { SLACK_CALLBACK_PATH, SLACK_USER_SCOPES, type SlackConnectionsConfig } from './config.js'
import { signConnectState, verifyConnectState } from './state.js'
import type { SlackConnectionStore } from './store.js'

export {
  CLIMATE_NOTICE_FLAG,
  climateNotice,
  climateNoticeEnabled,
  PostgresSlackClimateNotices,
  type SlackClimateNotices,
  sendClimateNotice,
} from './climate-notice.js'
export { loadSlackConnectionsConfig, SLACK_CALLBACK_PATH, SLACK_USER_SCOPES } from './config.js'
export { PostgresSlackConnectionStore } from './store.js'

export const SLACK_RETURN_PATH = '/me/slack'

const STATE_COOKIE = 'colmeia_slack_state'

const accessSchema = z
  .object({
    authed_user: z
      .object({ id: z.string(), scope: z.string().optional(), access_token: z.string().optional() })
      .loose()
      .optional(),
    team: z.object({ id: z.string() }).loose().optional(),
  })
  .loose()

export type SlackConnectionsDeps = {
  config: SlackConnectionsConfig
  botToken: string
  baseUrl: string
  stateSecret: string
  cipher: TokenCipher
  store: SlackConnectionStore
  people: { getPerson(id: string): Promise<{ workEmail: string } | undefined> }
  sessions: { viewer(token: string | undefined): Promise<Viewer | undefined> }
  fetch?: typeof fetch
  now?: () => number
}

export type ConnectedSlackToken = { personId: string; slackUserId: string; token: string }

export type SlackConnectionsModule = {
  available: boolean
  api: Hono<AuthEnv>
  authRoutes: Hono
  listConnected(): Promise<ConnectedSlackToken[]>
}

export function createUnavailableSlackConnections(): SlackConnectionsModule {
  const api = new Hono<AuthEnv>()
  api.get('/connection', (c) =>
    c.json({ available: false, connected: false, connectedAt: null, scopes: [] as string[] }),
  )
  api.delete('/connection', (c) => c.json({ error: 'slack_connection_unavailable' }, 404))
  const authRoutes = new Hono()
  authRoutes.all('*', (c) => c.json({ error: 'slack_connection_unavailable' }, 404))
  return {
    available: false,
    api,
    authRoutes,
    async listConnected() {
      return []
    },
  }
}

export function createSlackConnections(deps: SlackConnectionsDeps): SlackConnectionsModule {
  const { config, botToken, cipher, store, people, sessions, stateSecret } = deps
  const request = deps.fetch ?? fetch
  const now = deps.now ?? Date.now
  const baseUrl = deps.baseUrl.replace(/\/$/, '')
  const redirectUri = `${baseUrl}${SLACK_CALLBACK_PATH}`
  const secure = baseUrl.startsWith('https://')
  const workspace = createSlackWebApi(botToken, request)
  const done = (result: string) => `${SLACK_RETURN_PATH}?slack=${encodeURIComponent(result)}`
  let workspaceTeam: string | undefined

  const workspaceTeamId = async () => {
    if (workspaceTeam) return workspaceTeam
    try {
      const result = await callSlack(request, botToken, 'auth.test', new URLSearchParams())
      workspaceTeam = typeof result.team_id === 'string' ? result.team_id : undefined
    } catch (error) {
      console.error('slack team lookup failed', error instanceof SlackApiError ? error.code : 'unknown error')
    }
    return workspaceTeam
  }

  const revokeAtSlack = async (token: string) => {
    try {
      await callSlack(request, token, 'auth.revoke', new URLSearchParams())
    } catch (error) {
      console.error(
        'slack token revoke failed',
        error instanceof SlackApiError ? error.code : 'unknown error',
      )
    }
  }

  const api = new Hono<AuthEnv>()

  api.get('/connection', async (c) => {
    const connection = await store.active(c.get('viewer').personId)
    return c.json({
      available: true,
      connected: Boolean(connection),
      connectedAt: connection?.connectedAt ?? null,
      scopes: connection?.scopes ?? [],
    })
  })

  api.delete('/connection', async (c) => {
    const personId = c.get('viewer').personId
    const sealed = await store.sealedToken(personId)
    if (!sealed) return c.json({ disconnected: false })
    await revokeAtSlack(cipher.decrypt(sealed))
    return c.json({ disconnected: await store.revoke(personId) })
  })

  const authRoutes = new Hono()

  authRoutes.get('/connect', async (c) => {
    const viewer = await sessions.viewer(sessionToken(c))
    if (!viewer)
      return c.redirect(`/auth/google/start?return_to=${encodeURIComponent('/auth/slack/connect')}`)
    const nonce = newNonce()
    setCookie(c, STATE_COOKIE, nonce, { httpOnly: true, secure, sameSite: 'Lax', path: '/', maxAge: 600 })
    const url = new URL('https://slack.com/oauth/v2/authorize')
    url.searchParams.set('client_id', config.clientId)
    url.searchParams.set('user_scope', SLACK_USER_SCOPES.join(','))
    url.searchParams.set('redirect_uri', redirectUri)
    url.searchParams.set('state', signConnectState(stateSecret, viewer.personId, nonce, now()))
    const team = await workspaceTeamId()
    if (team) url.searchParams.set('team', team)
    return c.redirect(url.toString())
  })

  authRoutes.get('/callback', async (c) => {
    const cookieNonce = getCookie(c, STATE_COOKIE)
    deleteCookie(c, STATE_COOKIE, { path: '/' })
    const viewer = await sessions.viewer(sessionToken(c))
    if (!viewer) return c.redirect(done('sign_in_required'))
    if (c.req.query('error')) return c.redirect(done('access_denied'))
    const code = c.req.query('code')
    const state = c.req.query('state')
    const bound = state ? verifyConnectState(stateSecret, state, now()) : undefined
    if (!code || !bound || bound.personId !== viewer.personId || !sameNonce(bound.nonce, cookieNonce))
      return c.redirect(done('invalid_state'))

    let token: string | undefined
    try {
      const form = new URLSearchParams({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        code,
        redirect_uri: redirectUri,
      })
      const response = await request('https://slack.com/api/oauth.v2.access', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: form,
        signal: AbortSignal.timeout(10_000),
      })
      const parsed = accessSchema.safeParse(await response.json().catch(() => null))
      const ok = response.ok && parsed.success && (parsed.data as { ok?: boolean }).ok === true
      const granted = parsed.success ? parsed.data.authed_user : undefined
      if (!ok || !parsed.success || !granted?.access_token || !parsed.data.team)
        return c.redirect(done('oauth_failed'))
      token = granted.access_token
      const scopes = new Set((granted.scope ?? '').split(/[ ,]/).filter(Boolean))
      if (!SLACK_USER_SCOPES.every((scope) => scopes.has(scope))) {
        await revokeAtSlack(token)
        return c.redirect(done('missing_scope'))
      }
      const [person, slackEmail] = await Promise.all([
        people.getPerson(viewer.personId),
        workspace.userEmail(granted.id),
      ])
      if (!person || !slackEmail || slackEmail !== person.workEmail.toLowerCase()) {
        await revokeAtSlack(token)
        return c.redirect(done('other_account'))
      }
      await store.replace({
        personId: viewer.personId,
        slackUserId: granted.id,
        slackTeamId: parsed.data.team.id,
        scopes: SLACK_USER_SCOPES.join(' '),
        tokenCipher: cipher.encrypt(token),
      })
      return c.redirect(done('connected'))
    } catch (error) {
      console.error('slack connection failed', error instanceof Error ? error.message : 'unknown error')
      if (token) await revokeAtSlack(token)
      return c.redirect(done('oauth_failed'))
    }
  })

  return {
    available: true,
    api,
    authRoutes,
    async listConnected() {
      const connected: ConnectedSlackToken[] = []
      for (const { personId, slackUserId, tokenCipher } of await store.listSealed()) {
        try {
          connected.push({ personId, slackUserId, token: cipher.decrypt(tokenCipher) })
        } catch {
          console.error('a slack connection token could not be opened')
        }
      }
      return connected
    },
  }
}
