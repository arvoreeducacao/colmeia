import { Hono } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { z } from 'zod'
import type { AuthEnv } from '../auth/middleware.js'
import { proposalPatchSchema, salarySchema } from './model.js'
import { PromotionError, type PromotionService } from './service.js'

const statusOf: Record<PromotionError['code'], ContentfulStatusCode> = {
  not_found: 404,
  forbidden: 403,
  invalid_state: 409,
  invalid_input: 422,
}

export function createPromotionApi(service: PromotionService): Hono<AuthEnv> {
  const api = new Hono<AuthEnv>()
  api.onError((error, c) => {
    if (error instanceof PromotionError) return c.json({ error: error.code }, statusOf[error.code])
    if (error instanceof z.ZodError) return c.json({ error: 'invalid_input' }, 422)
    throw error
  })
  api.get('/:requestId', async (c) =>
    c.json(await service.details(c.get('viewer'), c.req.param('requestId'))),
  )
  api.put('/:requestId/proposal', async (c) => {
    const patch = proposalPatchSchema.parse(await c.req.json().catch(() => null))
    return c.json(await service.correct(c.get('viewer'), c.req.param('requestId'), patch))
  })
  api.get('/:requestId/pay', async (c) =>
    c.json(await service.payView(c.get('viewer'), c.req.param('requestId'))),
  )
  api.put('/:requestId/salary', async (c) => {
    const { salary } = salarySchema.parse(await c.req.json().catch(() => null))
    return c.json(await service.recordSalary(c.get('viewer'), c.req.param('requestId'), salary))
  })
  return api
}
