import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { z } from 'zod'
import type { AuthEnv } from '../auth/middleware.js'
import {
  DevelopmentError,
  type DevelopmentErrorCode,
  type DevelopmentService,
  planScopes,
} from './service.js'

const errorStatus: Record<DevelopmentErrorCode, ContentfulStatusCode> = {
  not_found: 404,
  forbidden: 403,
  invalid_state: 409,
  invalid_input: 400,
}

function handleError(error: unknown): { status: ContentfulStatusCode; body: { error: string } } {
  if (error instanceof DevelopmentError)
    return { status: errorStatus[error.code], body: { error: error.code } }
  if (error instanceof z.ZodError) return { status: 400, body: { error: 'invalid_input' } }
  throw error
}

const idSchema = z.uuid()
const scopeSchema = z.enum(planScopes).default('all')
const actionKeySchema = z.string().regex(/^[a-z][a-z0-9_]{0,39}$/)

export function createDevelopmentApi(service: DevelopmentService): Hono<AuthEnv> {
  const api = new Hono<AuthEnv>()
  api.use('*', bodyLimit({ maxSize: 64 * 1024 }))
  api.onError((error, c) => {
    const { status, body } = handleError(error)
    return c.json(body, status)
  })
  const id = (value: string) => idSchema.parse(value)

  api.get('/plans', async (c) =>
    c.json(await service.plans(c.get('viewer'), scopeSchema.parse(c.req.query('scope')))),
  )
  api.get('/candidates', async (c) =>
    c.json(await service.requestable(c.get('viewer'), scopeSchema.parse(c.req.query('scope')))),
  )
  api.post('/plans', async (c) => c.json(await service.request(c.get('viewer'), await c.req.json()), 201))
  api.get('/mine', async (c) => c.json(await service.mine(c.get('viewer'))))
  api.get('/plans/:id', async (c) =>
    c.json(
      await service.plan(c.get('viewer'), id(c.req.param('id')), scopeSchema.parse(c.req.query('scope'))),
    ),
  )
  api.put('/plans/:id', async (c) =>
    c.json(await service.edit(c.get('viewer'), id(c.req.param('id')), await c.req.json())),
  )
  api.post('/plans/:id/approve', async (c) =>
    c.json(await service.approve(c.get('viewer'), id(c.req.param('id')))),
  )
  api.post('/plans/:id/close', async (c) =>
    c.json(await service.close(c.get('viewer'), id(c.req.param('id')))),
  )
  api.put('/plans/:id/actions/:key', async (c) =>
    c.json(
      await service.markAction(
        c.get('viewer'),
        id(c.req.param('id')),
        actionKeySchema.parse(c.req.param('key')),
        await c.req.json(),
      ),
    ),
  )
  return api
}
