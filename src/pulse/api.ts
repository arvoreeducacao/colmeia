import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { z } from 'zod'
import type { AuthEnv } from '../auth/middleware.js'
import { surveyKinds } from './model.js'
import { PulseError, type PulseErrorCode, type PulseService, surveyViews } from './service.js'

const errorStatus: Record<PulseErrorCode, ContentfulStatusCode> = {
  not_found: 404,
  forbidden: 403,
  invalid_state: 409,
  invalid_input: 400,
  audience_too_small: 422,
  agent_unavailable: 503,
}

function handleError(error: unknown): { status: ContentfulStatusCode; body: { error: string } } {
  if (error instanceof PulseError) return { status: errorStatus[error.code], body: { error: error.code } }
  if (error instanceof z.ZodError) return { status: 400, body: { error: 'invalid_input' } }
  throw error
}

const idSchema = z.uuid()
const kindSchema = z.enum(surveyKinds).default('survey')
const viewSchema = z.enum(surveyViews).default('all')

export function createPulseApi(service: PulseService): Hono<AuthEnv> {
  const api = new Hono<AuthEnv>()
  api.use('*', bodyLimit({ maxSize: 64 * 1024 }))
  api.onError((error, c) => {
    const { status, body } = handleError(error)
    return c.json(body, status)
  })
  const id = (value: string | undefined) => idSchema.parse(value)
  const view = (value: string | undefined) => viewSchema.parse(value)

  api.get('/surveys', async (c) => c.json(await service.list(c.get('viewer'), view(c.req.query('scope')))))
  api.post('/proposals', async (c) => c.json(await service.propose(c.get('viewer'), await c.req.json())))
  api.post('/proposals/question', async (c) =>
    c.json(await service.writeQuestion(c.get('viewer'), await c.req.json())),
  )
  api.get('/surveys/model', (c) => c.json(service.model(kindSchema.parse(c.req.query('kind')))))
  api.post('/surveys', async (c) => c.json(await service.create(c.get('viewer'), await c.req.json()), 201))
  api.get('/surveys/:id', async (c) =>
    c.json(await service.detail(c.get('viewer'), id(c.req.param('id')), view(c.req.query('scope')))),
  )
  api.put('/surveys/:id', async (c) =>
    c.json(await service.update(c.get('viewer'), id(c.req.param('id')), await c.req.json())),
  )
  api.delete('/surveys/:id', async (c) => {
    await service.remove(c.get('viewer'), id(c.req.param('id')))
    return c.json({ ok: true })
  })
  api.post('/surveys/:id/open', async (c) =>
    c.json(await service.open(c.get('viewer'), id(c.req.param('id')))),
  )
  api.post('/surveys/:id/close', async (c) =>
    c.json(await service.close(c.get('viewer'), id(c.req.param('id')))),
  )
  api.get('/surveys/:id/results', async (c) =>
    c.json(await service.results(c.get('viewer'), id(c.req.param('id')), view(c.req.query('scope')))),
  )
  api.post('/surveys/:id/themes', async (c) =>
    c.json(await service.refreshThemes(c.get('viewer'), id(c.req.param('id'))), 202),
  )
  return api
}
