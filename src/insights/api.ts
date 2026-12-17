import { Hono } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { z } from 'zod'
import type { AuthEnv } from '../auth/middleware.js'
import { InsightsError, type InsightsService } from './service.js'

const errorStatus: Record<InsightsError['code'], ContentfulStatusCode> = {
  forbidden: 403,
  not_found: 404,
  invalid_state: 409,
}

const findingIdSchema = z.string().min(1).max(200)
const approvalSchema = z.object({ message: z.string().trim().min(1).max(4000).optional() })

export function createInsightsApi(service: InsightsService): Hono<AuthEnv> {
  const api = new Hono<AuthEnv>()
  api.onError((error, c) => {
    if (error instanceof InsightsError) return c.json({ error: error.code }, errorStatus[error.code])
    if (error instanceof z.ZodError) return c.json({ error: 'invalid_input' }, 400)
    throw error
  })
  api.get('/', async (c) => c.json(await service.current(c.get('viewer'))))
  api.post('/findings/:id/approve', async (c) => {
    const body = approvalSchema.parse(await c.req.json().catch(() => ({})))
    return c.json(
      await service.decide(
        c.get('viewer'),
        findingIdSchema.parse(c.req.param('id')),
        'approve',
        body.message,
      ),
    )
  })
  api.post('/findings/:id/dismiss', async (c) =>
    c.json(await service.decide(c.get('viewer'), findingIdSchema.parse(c.req.param('id')), 'dismiss')),
  )
  api.post('/findings/:id/undo', async (c) =>
    c.json(await service.undo(c.get('viewer'), findingIdSchema.parse(c.req.param('id')))),
  )
  return api
}
