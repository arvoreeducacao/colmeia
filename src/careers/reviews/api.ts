import { createHash, timingSafeEqual } from 'node:crypto'
import { Hono } from 'hono'
import { bearerAuth } from 'hono/bearer-auth'
import { bodyLimit } from 'hono/body-limit'
import type { ReviewAlertService } from './alerts.js'
import { inboundEmailSchema } from './types.js'

export type SenderIdentity = (token: string) => Promise<boolean>

const digest = (value: string) => createHash('sha256').update(value).digest()

export function createReviewAlertsApi(deps: {
  service: ReviewAlertService
  inboundToken: string
  identity?: SenderIdentity | null
}): Hono {
  if (deps.inboundToken.length < 32) throw new Error('the inbound token must have at least 32 characters')
  const expected = digest(deps.inboundToken)
  const app = new Hono()

  app.post(
    '/inbound',
    bearerAuth({
      verifyToken: async (token) =>
        timingSafeEqual(digest(token), expected) || ((await deps.identity?.(token)) ?? false),
    }),
    bodyLimit({ maxSize: 1024 * 1024, onError: (c) => c.json({ error: 'too_large' }, 413) }),
    async (c) => {
      const body = await c.req.json().catch(() => null)
      const email = inboundEmailSchema.safeParse(body)
      if (!email.success) return c.json({ error: 'invalid_email' }, 400)
      try {
        const result = await deps.service.receive(email.data)
        return c.json({ status: result.status }, 202)
      } catch {
        return c.json({ error: 'notify_failed' }, 502)
      }
    },
  )

  return app
}
