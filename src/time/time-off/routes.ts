import { type Context, Hono } from 'hono'
import { z } from 'zod'
import type { AuthEnv } from '../../auth/middleware.js'
import { TimeOffError, type TimeOffErrorCode, type TimeOffService } from './service.js'

const calendarDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const kind = z.enum(['vacation', 'day_off'])

const rangeBody = z.object({ kind, startDate: calendarDate, endDate: calendarDate })
const requestBody = rangeBody.extend({
  sellDays: z.boolean().optional(),
  thirteenthAdvance: z.boolean().optional(),
})
const recordBody = rangeBody.extend({ personId: z.uuid() })
const approveBody = z.object({ startDate: calendarDate.optional(), endDate: calendarDate.optional() })
const boardQuery = z.object({
  scope: z.enum(['mine', 'team', 'company']).default('mine'),
  teamId: z.string().min(1).optional(),
  from: calendarDate.optional(),
  days: z.coerce.number().int().min(1).max(92).optional(),
})
const exportQuery = z.object({ from: calendarDate, to: calendarDate })
const minimumBody = z.object({ minimum: z.number().int().min(0).nullable() })
const sentCsvQuery = z.object({ at: z.iso.datetime() })
const payrollSentBody = z.object({ ids: z.array(z.uuid()).min(1).max(500) })

const statusByCode: Record<TimeOffErrorCode, 403 | 404 | 409 | 422> = {
  not_found: 404,
  forbidden: 403,
  overlap: 409,
  not_pending: 409,
  invalid_dates: 422,
  in_the_past: 422,
  clt_rules: 422,
  short_notice: 422,
  missing_answers: 422,
  no_balance: 422,
}

async function body<T extends z.ZodType>(c: Context<AuthEnv>, schema: T): Promise<z.infer<T> | undefined> {
  const raw = await c.req.json().catch(() => undefined)
  const parsed = schema.safeParse(raw ?? {})
  return parsed.success ? parsed.data : undefined
}

export type TimeOffRoutesOptions = { imported?: boolean }

export function createTimeOffRoutes(
  service: TimeOffService,
  options: TimeOffRoutesOptions = {},
): Hono<AuthEnv> {
  const app = new Hono<AuthEnv>()
  const imported = options.imported ?? false

  app.onError((error, c) => {
    if (error instanceof TimeOffError) {
      return c.json({ error: error.code, issues: error.issues }, statusByCode[error.code])
    }
    throw error
  })

  app.get('/board', async (c) => {
    const query = boardQuery.safeParse(c.req.query())
    if (!query.success || (query.data.scope === 'team' && !query.data.teamId)) {
      return c.json({ error: 'invalid_query' }, 400)
    }
    return c.json({ ...(await service.board(c.get('viewer'), query.data)), imported })
  })

  app.get('/me', async (c) => c.json({ ...(await service.mine(c.get('viewer'))), imported }))

  app.get('/people/:personId', async (c) =>
    c.json(await service.ofPerson(c.get('viewer'), c.req.param('personId'))),
  )

  app.post('/requests', async (c) => {
    const input = await body(c, requestBody)
    if (!input) return c.json({ error: 'invalid_body' }, 400)
    return c.json(await service.request(c.get('viewer'), input), 201)
  })

  app.post('/requests/:id/approve', async (c) => {
    const input = await body(c, approveBody)
    if (!input) return c.json({ error: 'invalid_body' }, 400)
    return c.json(await service.decide(c.get('viewer'), c.req.param('id'), { approve: true, ...input }))
  })

  app.post('/requests/:id/decline', async (c) => {
    return c.json(await service.decide(c.get('viewer'), c.req.param('id'), { approve: false }))
  })

  app.post('/requests/:id/cancel', async (c) => {
    return c.json(await service.cancel(c.get('viewer'), c.req.param('id')))
  })

  app.post('/records', async (c) => {
    const input = await body(c, recordBody)
    if (!input) return c.json({ error: 'invalid_body' }, 400)
    return c.json(await service.record(c.get('viewer'), input), 201)
  })

  app.put('/teams/:teamId/minimum', async (c) => {
    const input = await body(c, minimumBody)
    if (!input) return c.json({ error: 'invalid_body' }, 400)
    await service.setTeamMinimum(c.get('viewer'), c.req.param('teamId'), input.minimum)
    return c.json({ teamId: c.req.param('teamId'), minimum: input.minimum })
  })

  app.get('/payroll', async (c) => c.json({ items: await service.payroll(c.get('viewer')) }))

  app.get('/payroll.csv', async (c) => {
    const csv = await service.payrollCsv(c.get('viewer'))
    c.header('Content-Type', 'text/csv; charset=utf-8')
    c.header('Content-Disposition', 'attachment; filename="time-off-payroll.csv"')
    c.header('Cache-Control', 'no-store')
    return c.body(csv)
  })

  app.get('/payroll/sent', async (c) => c.json({ batches: await service.payrollSent(c.get('viewer')) }))

  app.get('/payroll/sent.csv', async (c) => {
    const query = sentCsvQuery.safeParse(c.req.query())
    if (!query.success) return c.json({ error: 'invalid_query' }, 400)
    const csv = await service.payrollSentCsv(c.get('viewer'), query.data.at)
    if (csv === null) return c.json({ error: 'not_found' }, 404)
    c.header('Content-Type', 'text/csv; charset=utf-8')
    c.header(
      'Content-Disposition',
      `attachment; filename="time-off-payroll-${query.data.at.slice(0, 10)}.csv"`,
    )
    c.header('Cache-Control', 'no-store')
    return c.body(csv)
  })

  app.post('/payroll/sent', async (c) => {
    const input = await body(c, payrollSentBody)
    if (!input) return c.json({ error: 'invalid_body' }, 400)
    return c.json(await service.markSentToPayroll(c.get('viewer'), input.ids))
  })

  app.get('/export.csv', async (c) => {
    const query = exportQuery.safeParse(c.req.query())
    if (!query.success || query.data.from > query.data.to) return c.json({ error: 'invalid_query' }, 400)
    const csv = await service.exportApproved(c.get('viewer'), query.data.from, query.data.to)
    c.header('Content-Type', 'text/csv; charset=utf-8')
    c.header('Content-Disposition', `attachment; filename="time-off-${query.data.from}-${query.data.to}.csv"`)
    c.header('Cache-Control', 'no-store')
    return c.body(csv)
  })

  return app
}
