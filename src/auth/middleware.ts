import type { MiddlewareHandler } from 'hono'
import { getCookie } from 'hono/cookie'
import type { Viewer } from '../core/types.js'
import type { SessionStore } from './sessions.js'

export const SESSION_COOKIE = 'enxame_session'

export type AuthEnv = { Variables: { viewer: Viewer } }

const onBehalf = Symbol('enxame.onBehalf')

export type OnBehalfEnv = { [onBehalf]: Viewer }

export function onBehalfOf(viewer: Viewer): OnBehalfEnv {
  return { [onBehalf]: viewer }
}

function viewerOnBehalf(env: unknown): Viewer | undefined {
  if (typeof env !== 'object' || env === null || !(onBehalf in env)) return undefined
  return (env as OnBehalfEnv)[onBehalf]
}

export function requireViewer(sessions: SessionStore): MiddlewareHandler<AuthEnv> {
  return async (c, next) => {
    const viewer = viewerOnBehalf(c.env) ?? (await sessions.viewer(getCookie(c, SESSION_COOKIE)))
    if (!viewer) return c.json({ error: 'unauthenticated' }, 401)
    c.set('viewer', viewer)
    await next()
  }
}
