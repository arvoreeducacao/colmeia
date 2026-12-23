import type { Context, MiddlewareHandler } from 'hono'
import { deleteCookie, getCookie } from 'hono/cookie'
import type { Viewer } from '../core/types.js'
import type { SessionStore } from './sessions.js'

export const SESSION_COOKIE = 'colmeia_session'
const PREVIOUS_SESSION_COOKIE = 'enxame_session'

export const sessionToken = (c: Context): string | undefined =>
  getCookie(c, SESSION_COOKIE) ?? getCookie(c, PREVIOUS_SESSION_COOKIE)

export function sessionTokenOf(cookieHeader: string | undefined): string | undefined {
  const cookies = new Map(
    (cookieHeader ?? '').split(';').flatMap((part) => {
      const at = part.indexOf('=')
      if (at < 0) return []
      try {
        return [[part.slice(0, at).trim(), decodeURIComponent(part.slice(at + 1).trim())] as const]
      } catch {
        return []
      }
    }),
  )
  return cookies.get(SESSION_COOKIE) ?? cookies.get(PREVIOUS_SESSION_COOKIE)
}

export function clearSessionCookies(c: Context): void {
  deleteCookie(c, SESSION_COOKIE, { path: '/' })
  if (getCookie(c, PREVIOUS_SESSION_COOKIE) !== undefined)
    deleteCookie(c, PREVIOUS_SESSION_COOKIE, { path: '/' })
}

export type AuthEnv = { Variables: { viewer: Viewer } }

const onBehalf = Symbol('colmeia.onBehalf')

export type OnBehalfEnv = { [onBehalf]: Viewer }

export function onBehalfOf(viewer: Viewer): OnBehalfEnv {
  return { [onBehalf]: viewer }
}

function viewerOnBehalf(env: unknown): Viewer | undefined {
  if (typeof env !== 'object' || env === null || !(onBehalf in env)) return undefined
  return (env as OnBehalfEnv)[onBehalf]
}

export function isTrainingPath(path: string): boolean {
  return path === '/api/me' || path === '/api/client-events' || path.startsWith('/api/learning/')
}

export function requireViewer(sessions: SessionStore): MiddlewareHandler<AuthEnv> {
  return async (c, next) => {
    const viewer =
      viewerOnBehalf(c.env) ??
      (await sessions.viewer(sessionToken(c), { training: isTrainingPath(c.req.path) }))
    if (!viewer) return c.json({ error: 'unauthenticated' }, 401)
    c.set('viewer', viewer)
    await next()
  }
}
