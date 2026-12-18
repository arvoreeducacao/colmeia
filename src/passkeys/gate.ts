import type { MiddlewareHandler } from 'hono'
import { type AuthEnv, sessionToken } from '../auth/middleware.js'
import type { PasskeySessions } from './service.js'

export function requireFreshPasskey(
  sessions: Pick<PasskeySessions, 'hasFreshPasskey'>,
): MiddlewareHandler<AuthEnv> {
  return async (c, next) => {
    const viewer = c.get('viewer')
    if (viewer.roles.includes('listening_recipient') && !(await sessions.hasFreshPasskey(sessionToken(c))))
      return c.json({ error: 'passkey_required' }, 403)
    await next()
  }
}
