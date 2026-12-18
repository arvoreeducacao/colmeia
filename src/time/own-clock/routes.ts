import { Hono } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { z } from 'zod'
import type { AuthEnv } from '../../auth/middleware.js'
import { OwnClockError, type OwnClockErrorCode, type OwnClockService } from './service.js'
import { adjustmentKinds, clockSettingsInputSchema, personRuleInputSchema } from './types.js'

const statusOf: Record<OwnClockErrorCode, ContentfulStatusCode> = {
  forbidden: 403,
  not_found: 404,
  invalid: 400,
  clock_off: 409,
  not_required: 409,
  month_closed: 409,
  status_changed: 409,
  too_soon: 409,
  not_pending: 409,
  already_closed: 409,
  not_closed: 409,
  external_clock: 409,
}

const punchBody = z.object({
  expected: z.enum(['not_started', 'working', 'on_break', 'done']).optional(),
})

const adjustmentBody = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  kind: z.enum(adjustmentKinds),
  time: z
    .string()
    .regex(/^\d{2}:\d{2}$/)
    .nullable()
    .default(null),
  reason: z.string().min(1).max(500),
})

const decisionBody = z.object({ approve: z.boolean() })

export function createOwnClockRoutes(service: OwnClockService): Hono<AuthEnv> {
  const app = new Hono<AuthEnv>()

  app.onError((error, c) => {
    if (error instanceof OwnClockError) return c.json({ error: error.code }, statusOf[error.code])
    throw error
  })

  const body = async <T>(schema: z.ZodType<T>, raw: Promise<unknown>) => {
    const parsed = schema.safeParse((await raw.catch(() => undefined)) ?? {})
    if (!parsed.success) throw new OwnClockError('invalid')
    return parsed.data
  }

  app.get('/me', async (c) => c.json(await service.me(c.get('viewer'))))

  app.post('/me/punches', async (c) => {
    const { expected } = await body(punchBody, c.req.json())
    return c.json(await service.punch(c.get('viewer').personId, 'web', expected), 201)
  })

  app.post('/me/adjustments', async (c) => {
    const input = await body(adjustmentBody, c.req.json())
    return c.json(await service.requestAdjustment(c.get('viewer'), input), 201)
  })

  app.delete('/me/adjustments/:id', async (c) => {
    await service.cancelAdjustment(c.get('viewer'), c.req.param('id'))
    return c.body(null, 204)
  })

  app.get('/people/:personId/months/:month', async (c) =>
    c.json(await service.month(c.get('viewer'), c.req.param('personId'), c.req.param('month'))),
  )

  app.get('/adjustments/pending', async (c) =>
    c.json({ items: await service.pendingAdjustments(c.get('viewer')) }),
  )

  app.post('/adjustments/:id/decision', async (c) => {
    const { approve } = await body(decisionBody, c.req.json())
    return c.json(await service.decide(c.get('viewer'), c.req.param('id'), approve))
  })

  app.get('/company/months/:month', async (c) =>
    c.json(await service.company(c.get('viewer'), c.req.param('month'))),
  )

  app.get('/company/months/:month/payroll.csv', async (c) => {
    const month = c.req.param('month')
    const csv = await service.payrollCsv(c.get('viewer'), month)
    return c.body(csv, 200, {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="ponto-${month}.csv"`,
    })
  })

  app.post('/company/months/:month/close', async (c) =>
    c.json(await service.close(c.get('viewer'), c.req.param('month'))),
  )

  app.post('/company/months/:month/reopen', async (c) =>
    c.json(await service.reopen(c.get('viewer'), c.req.param('month'))),
  )

  app.get('/settings', async (c) => c.json(await service.settings(c.get('viewer'))))

  app.put('/settings', async (c) => {
    const input = await body(clockSettingsInputSchema, c.req.json())
    return c.json(await service.saveSettings(c.get('viewer'), input))
  })

  app.put('/settings/people/:personId', async (c) => {
    const input = await body(personRuleInputSchema, c.req.json())
    return c.json(await service.setRule(c.get('viewer'), c.req.param('personId'), input))
  })

  return app
}
