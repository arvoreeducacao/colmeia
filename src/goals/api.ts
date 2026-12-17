import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { z } from 'zod'
import type { AuthEnv } from '../auth/middleware.js'
import { GoalsError, type GoalsErrorCode, type GoalsService } from './service.js'

const errorStatus: Record<GoalsErrorCode, ContentfulStatusCode> = {
  not_found: 404,
  forbidden: 403,
  invalid_state: 409,
  invalid_input: 400,
}

function handleError(error: unknown): { status: ContentfulStatusCode; body: { error: string } } {
  if (error instanceof GoalsError) return { status: errorStatus[error.code], body: { error: error.code } }
  if (error instanceof z.ZodError) return { status: 400, body: { error: 'invalid_input' } }
  throw error
}

const idSchema = z.uuid()

export function createGoalsApi(service: GoalsService): Hono<AuthEnv> {
  const api = new Hono<AuthEnv>()
  api.use('*', bodyLimit({ maxSize: 32 * 1024 }))
  api.onError((error, c) => {
    const { status, body } = handleError(error)
    return c.json(body, status)
  })
  const id = (value: string) => idSchema.parse(value)

  api.get('/', async (c) => c.json(await service.overview(c.get('viewer'))))
  api.post('/cycles', async (c) => c.json(await service.openCycle(c.get('viewer'), await c.req.json()), 201))
  api.post('/cycles/:id/close', async (c) =>
    c.json(await service.closeCycle(c.get('viewer'), id(c.req.param('id')))),
  )
  api.post('/alerts/:id/decide', async (c) =>
    c.json(await service.decide(c.get('viewer'), id(c.req.param('id')), await c.req.json())),
  )
  api.post('/alerts/:id/undo', async (c) =>
    c.json(await service.undo(c.get('viewer'), id(c.req.param('id')))),
  )
  api.post('/items', async (c) => c.json(await service.create(c.get('viewer'), await c.req.json()), 201))
  api.get('/items/:id', async (c) => c.json(await service.goal(c.get('viewer'), id(c.req.param('id')))))
  api.put('/items/:id', async (c) =>
    c.json(await service.edit(c.get('viewer'), id(c.req.param('id')), await c.req.json())),
  )
  api.post('/items/:id/approve', async (c) =>
    c.json(await service.approve(c.get('viewer'), id(c.req.param('id')))),
  )
  api.post('/items/:id/updates', async (c) =>
    c.json(await service.update(c.get('viewer'), id(c.req.param('id')), await c.req.json())),
  )
  api.post('/items/:id/finish', async (c) =>
    c.json(await service.finish(c.get('viewer'), id(c.req.param('id')), await c.req.json())),
  )
  return api
}
