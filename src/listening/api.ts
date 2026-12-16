import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { z } from 'zod'
import type { AuthEnv } from '../auth/middleware.js'
import { ListeningError, type ListeningErrorCode, type ListeningService } from './service.js'

const errorStatus: Record<ListeningErrorCode, ContentfulStatusCode> = {
  not_found: 404,
  forbidden: 403,
  invalid_state: 409,
  invalid_input: 400,
  no_recipients: 409,
}

function handleError(error: unknown): { status: ContentfulStatusCode; body: { error: string } } {
  if (error instanceof ListeningError) return { status: errorStatus[error.code], body: { error: error.code } }
  if (error instanceof z.ZodError) return { status: 400, body: { error: 'invalid_input' } }
  throw error
}

const idSchema = z.uuid()

export function createListeningApi(service: ListeningService): Hono<AuthEnv> {
  const api = new Hono<AuthEnv>()
  api.use('*', bodyLimit({ maxSize: 64 * 1024 }))
  api.onError((error, c) => {
    const { status, body } = handleError(error)
    return c.json(body, status)
  })
  const id = (value: string | undefined) => idSchema.parse(value)

  api.get('/reports', async (c) => c.json(await service.list(c.get('viewer'))))
  api.get('/reports/:id', async (c) => c.json(await service.detail(c.get('viewer'), id(c.req.param('id')))))
  api.post('/reports/:id/messages', async (c) =>
    c.json(await service.reply(c.get('viewer'), id(c.req.param('id')), await c.req.json()), 201),
  )
  api.post('/reports/:id/status', async (c) =>
    c.json(await service.setStatus(c.get('viewer'), id(c.req.param('id')), await c.req.json())),
  )
  api.get('/recipients', async (c) => c.json(await service.recipients(c.get('viewer'))))
  api.put('/recipients/:personId', async (c) =>
    c.json(await service.addRecipient(c.get('viewer'), id(c.req.param('personId')))),
  )
  api.delete('/recipients/:personId', async (c) =>
    c.json(await service.removeRecipient(c.get('viewer'), id(c.req.param('personId')))),
  )
  return api
}
