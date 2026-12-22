import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { z } from 'zod'
import type { AuthEnv } from '../../auth/middleware.js'
import { ProbationError, type ProbationErrorCode, type ProbationService } from './service.js'

const errorStatus: Record<ProbationErrorCode, ContentfulStatusCode> = {
  not_found: 404,
  forbidden: 403,
  invalid_state: 409,
  invalid_input: 400,
}

function handleError(error: unknown): { status: ContentfulStatusCode; body: { error: string } } {
  if (error instanceof ProbationError) return { status: errorStatus[error.code], body: { error: error.code } }
  if (error instanceof z.ZodError) return { status: 400, body: { error: 'invalid_input' } }
  throw error
}

const idSchema = z.uuid()
const daySchema = z.coerce.number().int().min(1).max(365)
const statusSchema = z.enum(['open', 'all']).default('open')
const scopeSchema = z.enum(['all', 'team']).default('all')

export function createProbationApi(service: ProbationService): Hono<AuthEnv> {
  const api = new Hono<AuthEnv>()
  api.use('*', bodyLimit({ maxSize: 64 * 1024 }))
  api.onError((error, c) => {
    const { status, body } = handleError(error)
    return c.json(body, status)
  })

  api.get('/', async (c) =>
    c.json(
      await service.list(c.get('viewer'), {
        status: statusSchema.parse(c.req.query('status')),
        scope: scopeSchema.parse(c.req.query('scope')),
      }),
    ),
  )
  api.post('/', async (c) => c.json(await service.start(c.get('viewer'), await c.req.json()), 201))
  api.get('/candidates', async (c) => c.json(await service.candidates(c.get('viewer'))))
  api.get('/questions', async (c) => c.json(await service.questions(c.get('viewer'))))
  api.put('/questions', async (c) =>
    c.json(await service.approveQuestions(c.get('viewer'), await c.req.json())),
  )
  api.put('/questions/draft', async (c) =>
    c.json(await service.saveQuestionDraft(c.get('viewer'), await c.req.json())),
  )
  api.delete('/questions/leader', async (c) => c.json(await service.removeLeaderQuestions(c.get('viewer'))))
  api.get('/:id', async (c) =>
    c.json(await service.detail(c.get('viewer'), idSchema.parse(c.req.param('id')))),
  )
  api.post('/:id/checkpoints/:day/decision', async (c) =>
    c.json(
      await service.decide(
        c.get('viewer'),
        idSchema.parse(c.req.param('id')),
        daySchema.parse(c.req.param('day')),
        await c.req.json(),
      ),
    ),
  )
  api.post('/:id/cancel', async (c) =>
    c.json(await service.cancel(c.get('viewer'), idSchema.parse(c.req.param('id')), await c.req.json())),
  )
  return api
}
