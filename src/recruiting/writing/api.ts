import { Hono } from 'hono'
import { z } from 'zod'
import type { AuthEnv } from '../../auth/middleware.js'
import { handleError } from '../api.js'
import type { WritingAssessmentsService } from './service.js'
import { writingAssessmentInputSchema } from './types.js'

const idSchema = z.uuid()

export function createWritingAssessmentRoutes(service: WritingAssessmentsService): Hono<AuthEnv> {
  const api = new Hono<AuthEnv>()
  api.onError((error, c) => {
    const handled = handleError(error)
    return c.json(handled.body, handled.status)
  })
  api.get('/', async (c) => c.json(await service.list()))
  api.post('/', async (c) => {
    const input = writingAssessmentInputSchema.parse(await c.req.json().catch(() => null))
    return c.json(await service.create(c.get('viewer'), input), 201)
  })
  api.get('/:id', async (c) => c.json(await service.get(idSchema.parse(c.req.param('id')))))
  api.put('/:id', async (c) => {
    const input = writingAssessmentInputSchema.parse(await c.req.json().catch(() => null))
    return c.json(await service.update(c.get('viewer'), idSchema.parse(c.req.param('id')), input))
  })
  api.post('/:id/archive', async (c) =>
    c.json(await service.archive(c.get('viewer'), idSchema.parse(c.req.param('id')))),
  )
  return api
}
