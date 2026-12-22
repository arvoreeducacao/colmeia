import { Hono } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { z } from 'zod'
import type { AuthEnv } from '../auth/middleware.js'
import { FlowError } from '../flows/engine.js'
import type { MailRoutes } from './mail-route.js'
import { cutSystemSchema, exitPatchSchema, manyRequestSchema } from './model.js'
import { OffboardingError, type OffboardingService } from './service.js'

const statusOf: Record<OffboardingError['code'] | FlowError['code'], ContentfulStatusCode> = {
  not_found: 404,
  forbidden: 403,
  invalid_state: 409,
  invalid_input: 422,
  no_template: 409,
  unknown_action: 422,
  agents_off: 503,
}

export function createOffboardingApi(service: OffboardingService, mail: MailRoutes): Hono<AuthEnv> {
  const api = new Hono<AuthEnv>()
  api.onError((error, c) => {
    if (error instanceof OffboardingError) return c.json({ error: error.code }, statusOf[error.code])
    if (error instanceof FlowError) return c.json({ error: error.code }, statusOf[error.code])
    if (error instanceof z.ZodError) return c.json({ error: 'invalid_input' }, 422)
    throw error
  })
  api.post('/requests', async (c) => {
    const input = manyRequestSchema.parse(await c.req.json().catch(() => null))
    return c.json(await service.requestMany(c.get('viewer'), input), 201)
  })
  api.get('/:requestId', async (c) =>
    c.json(await service.details(c.get('viewer'), c.req.param('requestId'))),
  )
  api.put('/:requestId/exit', async (c) => {
    const patch = exitPatchSchema.parse(await c.req.json().catch(() => null))
    return c.json(await service.correct(c.get('viewer'), c.req.param('requestId'), patch))
  })
  api.post('/:requestId/cutoff/:system/retry', async (c) => {
    const system = cutSystemSchema.parse(c.req.param('system'))
    await service.retryCut(c.get('viewer'), c.req.param('requestId'), system)
    return c.json({ ok: true })
  })
  api.post('/:requestId/cutoff/:system/done', async (c) => {
    const system = cutSystemSchema.parse(c.req.param('system'))
    await service.finishCut(c.get('viewer'), c.req.param('requestId'), system)
    return c.json({ ok: true })
  })
  api.put('/:requestId/mail', async (c) => {
    const { to } = z.object({ to: z.uuid().nullable() }).parse(await c.req.json().catch(() => null))
    return c.json(await mail.choose(c.get('viewer'), c.req.param('requestId'), to))
  })
  api.post('/:requestId/mail/confirm', async (c) =>
    c.json(await mail.confirm(c.get('viewer'), c.req.param('requestId'))),
  )
  api.post('/:requestId/mail/done', async (c) =>
    c.json(await mail.markDone(c.get('viewer'), c.req.param('requestId'))),
  )
  return api
}
