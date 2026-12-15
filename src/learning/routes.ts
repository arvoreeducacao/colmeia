import { type Context, Hono } from 'hono'
import { z } from 'zod'
import type { AuthEnv } from '../auth/middleware.js'
import { answerSchema, trackSchema } from './content.js'
import { LearningError, type LearningErrorCode, type LearningService } from './service.js'

const key = z.string().min(1).max(80)
const checkBody = z.object({ questionId: key, answer: answerSchema })
const completeBody = z.object({ answers: z.record(key, answerSchema) })
const trackBody = z.looseObject({})

const statusByCode: Record<LearningErrorCode, 403 | 404 | 409 | 422> = {
  forbidden: 403,
  not_found: 404,
  locked: 409,
  not_completed: 409,
  unknown_question: 422,
  wrong_answers: 422,
}

async function body<T extends z.ZodType>(c: Context<AuthEnv>, schema: T): Promise<z.infer<T> | undefined> {
  const raw = await c.req.json().catch(() => undefined)
  const parsed = schema.safeParse(raw ?? {})
  return parsed.success ? parsed.data : undefined
}

export function createLearningRoutes(service: LearningService): Hono<AuthEnv> {
  const app = new Hono<AuthEnv>()

  app.onError((error, c) => {
    if (error instanceof LearningError) return c.json({ error: error.code }, statusByCode[error.code])
    throw error
  })

  app.get('/me', async (c) => c.json(await service.mine(c.get('viewer'))))

  app.get('/me/tracks/:trackId/certificate', async (c) =>
    c.json(await service.certificate(c.get('viewer'), c.req.param('trackId'))),
  )

  app.get('/tracks', async (c) => c.json(await service.overview(c.get('viewer'))))

  app.get('/tracks/:trackId/people', async (c) =>
    c.json(await service.people(c.get('viewer'), c.req.param('trackId'))),
  )

  app.get('/tracks/:trackId/people/:personId/certificate', async (c) =>
    c.json(await service.certificate(c.get('viewer'), c.req.param('trackId'), c.req.param('personId'))),
  )

  app.get('/tracks/:trackId', async (c) =>
    c.json(await service.track(c.get('viewer'), c.req.param('trackId'))),
  )

  app.put('/tracks/:trackId', async (c) => {
    const raw = await body(c, trackBody)
    const parsed = trackSchema.safeParse({ ...raw, id: c.req.param('trackId') })
    if (!parsed.success) return c.json({ error: 'invalid_body', issues: z.flattenError(parsed.error) }, 400)
    return c.json(await service.saveTrack(c.get('viewer'), parsed.data))
  })

  app.get('/tracks/:trackId/lessons/:lessonId', async (c) =>
    c.json(await service.lesson(c.get('viewer'), c.req.param('trackId'), c.req.param('lessonId'))),
  )

  app.post('/tracks/:trackId/lessons/:lessonId/check', async (c) => {
    const input = await body(c, checkBody)
    if (!input) return c.json({ error: 'invalid_body' }, 400)
    return c.json(
      await service.check(c.get('viewer'), c.req.param('trackId'), c.req.param('lessonId'), input),
    )
  })

  app.post('/tracks/:trackId/lessons/:lessonId/complete', async (c) => {
    const input = await body(c, completeBody)
    if (!input) return c.json({ error: 'invalid_body' }, 400)
    return c.json(
      await service.complete(c.get('viewer'), c.req.param('trackId'), c.req.param('lessonId'), input.answers),
    )
  })

  return app
}
