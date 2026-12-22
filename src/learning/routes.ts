import { type Context, Hono } from 'hono'
import { z } from 'zod'
import type { AuthEnv } from '../auth/middleware.js'
import {
  answerSchema,
  audienceSchema,
  defaultTrackTypeId,
  emailPlanSchema,
  emailStepSchema,
  trackSchema,
} from './content.js'
import { LearningError, type LearningErrorCode, type LearningService } from './service.js'

const key = z.string().min(1).max(80)
const checkBody = z.object({ questionId: key, answer: answerSchema })
const completeBody = z.object({
  answers: z.record(key, answerSchema),
  confirmed: z.array(key).max(5).default([]),
})
const trackBody = z.looseObject({})
const name = z.string().trim().min(1).max(120)
const typeBody = z.object({ name: z.string().trim().min(1).max(40) })
const settingsBody = z.object({
  title: name,
  type: key.optional(),
  required: z.boolean().default(false),
  audience: audienceSchema,
  emailPlan: emailPlanSchema,
  units: z
    .array(
      z.object({
        id: key,
        steps: z.array(z.union([z.object({ kind: z.literal('lesson'), id: key }), emailStepSchema])).max(40),
      }),
    )
    .min(1)
    .max(30),
})
const newTrackBody = z.object({
  title: name,
  type: key.default(defaultTrackTypeId),
  audience: audienceSchema,
  emailPlan: emailPlanSchema,
  steps: z.array(emailStepSchema).min(1).max(6),
})

const statusByCode: Record<LearningErrorCode, 403 | 404 | 409 | 422> = {
  forbidden: 403,
  not_found: 404,
  locked: 409,
  not_completed: 409,
  unknown_question: 422,
  wrong_answers: 422,
  not_confirmed: 422,
  invalid_steps: 422,
  invalid_audience: 422,
  invalid_plan: 422,
  unknown_type: 422,
  unknown_scenario: 422,
  emails_running: 409,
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

  app.get('/me/team', async (c) => c.json(await service.team(c.get('viewer'))))

  app.get('/me/team/tracks/:trackId/people', async (c) =>
    c.json(await service.people(c.get('viewer'), c.req.param('trackId'), 'team')),
  )

  app.get('/me/tracks/:trackId/certificate', async (c) =>
    c.json(await service.certificate(c.get('viewer'), c.req.param('trackId'))),
  )

  app.get('/track-types', async (c) => c.json(await service.trackTypes(c.get('viewer'))))

  app.post('/track-types', async (c) => {
    const input = await body(c, typeBody)
    if (!input) return c.json({ error: 'invalid_body' }, 400)
    return c.json(await service.createTrackType(c.get('viewer'), input), 201)
  })

  app.get('/tracks', async (c) => c.json(await service.overview(c.get('viewer'))))

  app.post('/tracks', async (c) => {
    const input = await body(c, newTrackBody)
    if (!input) return c.json({ error: 'invalid_body' }, 400)
    return c.json(await service.createTrack(c.get('viewer'), input), 201)
  })

  app.get('/tracks/:trackId/settings', async (c) =>
    c.json(await service.settings(c.get('viewer'), c.req.param('trackId'))),
  )

  app.put('/tracks/:trackId/settings', async (c) => {
    const input = await body(c, settingsBody)
    if (!input) return c.json({ error: 'invalid_body' }, 400)
    return c.json(await service.saveSettings(c.get('viewer'), c.req.param('trackId'), input))
  })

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

  app.get('/tracks/:trackId/lessons/:lessonId/files/:name', async (c) => {
    const { trackId, lessonId, name: file } = c.req.param()
    const found = await service.file(c.get('viewer'), trackId, lessonId, file)
    c.header('cache-control', 'private, no-store')
    if (found.kind === 'link') return c.redirect(found.url, 302)
    return c.body(found.text, 200, { 'content-type': 'text/vtt; charset=utf-8' })
  })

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
      await service.complete(
        c.get('viewer'),
        c.req.param('trackId'),
        c.req.param('lessonId'),
        input.answers,
        input.confirmed,
      ),
    )
  })

  return app
}
