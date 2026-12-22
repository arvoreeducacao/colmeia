import { type Context, Hono } from 'hono'
import { z } from 'zod'
import type { AuthEnv } from '../auth/middleware.js'
import { AccessError, type AccessErrorCode, type AccessService } from './service.js'

const id = z.string().min(1).max(80)
const scope = z.string().trim().min(1).max(80).nullable()
const systemBody = z.object({
  name: z.string().trim().min(1).max(60),
  icon: z
    .string()
    .regex(/^[a-z0-9-]{1,40}$/)
    .nullable()
    .default(null),
})
const packageBody = z.object({
  items: z.array(z.object({ systemId: id, scope: scope.default(null) })).max(60),
})
const requestBody = z.object({
  personId: z.uuid(),
  systemId: id,
  action: z.enum(['grant', 'revoke']),
  scope: scope.optional(),
})
const registrationBody = z.object({
  email: z.email().max(254),
  name: z.string().trim().min(2).max(120),
  positionId: z.uuid(),
  teamId: z.uuid(),
  leaderId: z.uuid().nullable().default(null),
  startDate: z.iso.date(),
  seniorityId: z.uuid().nullable().default(null),
})
const outsideBody = z.object({ email: z.email().max(254), outside: z.boolean() })
const leftoversBody = z.object({ taskIds: z.array(z.string().min(1)).max(500).optional() })

const statusByCode: Record<AccessErrorCode, 403 | 404 | 409 | 422 | 502> = {
  forbidden: 403,
  not_found: 404,
  not_open: 409,
  unknown_system: 422,
  unknown_person: 422,
  unknown_position: 422,
  unknown_seniority: 422,
  unknown_team: 422,
  executor_failed: 502,
}

async function body<T extends z.ZodType>(c: Context<AuthEnv>, schema: T): Promise<z.infer<T> | undefined> {
  const raw = await c.req.json().catch(() => undefined)
  const parsed = schema.safeParse(raw ?? {})
  return parsed.success ? parsed.data : undefined
}

export function createAccessRoutes(service: AccessService): Hono<AuthEnv> {
  const app = new Hono<AuthEnv>()

  app.onError((error, c) => {
    if (error instanceof AccessError) {
      return c.json(
        error.reason ? { error: error.code, reason: error.reason } : { error: error.code },
        statusByCode[error.code],
      )
    }
    throw error
  })

  app.get('/board', async (c) => c.json(await service.board(c.get('viewer'))))

  app.post('/tasks', async (c) => {
    const input = await body(c, requestBody)
    if (!input) return c.json({ error: 'invalid_body' }, 400)
    return c.json(await service.request(c.get('viewer'), input), 201)
  })

  app.post('/tasks/leftovers/done', async (c) => {
    const input = await body(c, leftoversBody)
    if (!input) return c.json({ error: 'invalid_body' }, 400)
    return c.json({ done: await service.completeLeftovers(c.get('viewer'), input.taskIds) })
  })

  app.post('/tasks/leftovers/remove', async (c) => c.json(await service.removeLeftovers(c.get('viewer'))))

  app.post('/unregistered/register', async (c) => {
    const input = await body(c, registrationBody)
    if (!input) return c.json({ error: 'invalid_body' }, 400)
    return c.json(await service.register(c.get('viewer'), input), 201)
  })

  app.put('/unregistered/outside', async (c) => {
    const input = await body(c, outsideBody)
    if (!input) return c.json({ error: 'invalid_body' }, 400)
    await service.setOutside(c.get('viewer'), input.email, input.outside)
    return c.body(null, 204)
  })

  app.post('/readings/refresh', async (c) => c.json({ state: await service.readNow(c.get('viewer')) }))

  app.post('/tasks/:taskId/done', async (c) =>
    c.json(await service.completeTask(c.get('viewer'), c.req.param('taskId'))),
  )

  app.post('/tasks/:taskId/dismiss', async (c) =>
    c.json(await service.dismissTask(c.get('viewer'), c.req.param('taskId'))),
  )

  app.put('/systems/:systemId', async (c) => {
    const systemId = id.safeParse(c.req.param('systemId'))
    const input = await body(c, systemBody)
    if (!systemId.success || !input) return c.json({ error: 'invalid_body' }, 400)
    return c.json(await service.saveSystem(c.get('viewer'), { id: systemId.data, ...input }))
  })

  app.put('/packages/:positionId', async (c) => {
    const positionId = z.uuid().safeParse(c.req.param('positionId'))
    const input = await body(c, packageBody)
    if (!positionId.success || !input) return c.json({ error: 'invalid_body' }, 400)
    return c.json(await service.savePackage(c.get('viewer'), positionId.data, input.items))
  })

  return app
}
