import { Hono } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { z } from 'zod'
import type { AuthEnv } from '../auth/middleware.js'
import { draftInputSchema, policyInputSchema, questionSchema } from './model.js'
import { PoliciesError, type PoliciesService } from './service.js'

const errorStatus: Record<PoliciesError['code'], ContentfulStatusCode> = {
  forbidden: 403,
  not_found: 404,
  invalid_state: 409,
}

const idSchema = z.string().min(1).max(200)
const topicSchema = z.object({ topic: z.string().trim().min(1).max(120) })
const approvalSchema = z.object({ message: z.string().trim().min(1).max(4000).optional() })

export function createPoliciesApi(service: PoliciesService): Hono<AuthEnv> {
  const api = new Hono<AuthEnv>()
  api.onError((error, c) => {
    if (error instanceof PoliciesError) return c.json({ error: error.code }, errorStatus[error.code])
    if (error instanceof z.ZodError) return c.json({ error: 'invalid_input' }, 400)
    throw error
  })
  const id = (value: string | undefined) => idSchema.parse(value)
  api.get('/', async (c) => c.json(await service.board(c.get('viewer'))))
  api.get('/readable', async (c) => c.json({ policies: await service.readable(c.get('viewer')) }))
  api.post('/ask', async (c) => {
    const body = questionSchema.parse(await c.req.json())
    return c.json(await service.ask(c.get('viewer'), body.question, 'web'))
  })
  api.post('/', async (c) =>
    c.json(await service.create(c.get('viewer'), policyInputSchema.parse(await c.req.json())), 201),
  )
  api.post('/suggestions/draft', async (c) => {
    const body = topicSchema.parse(await c.req.json())
    return c.json(await service.draftFromSuggestion(c.get('viewer'), body.topic))
  })
  api.post('/suggestions/dismiss', async (c) => {
    await service.dismissSuggestion(c.get('viewer'), topicSchema.parse(await c.req.json()).topic)
    return c.json({ ok: true })
  })
  api.post('/suggestions/undo', async (c) => {
    await service.undoSuggestion(c.get('viewer'), topicSchema.parse(await c.req.json()).topic)
    return c.json({ ok: true })
  })
  api.post('/notices/:id/approve', async (c) => {
    const body = approvalSchema.parse(await c.req.json().catch(() => ({})))
    return c.json(await service.approveNotice(c.get('viewer'), id(c.req.param('id')), body.message))
  })
  api.post('/notices/:id/dismiss', async (c) =>
    c.json(await service.dismissNotice(c.get('viewer'), id(c.req.param('id')))),
  )
  api.post('/notices/:id/undo', async (c) =>
    c.json(await service.undoNotice(c.get('viewer'), id(c.req.param('id')))),
  )
  api.get('/:id', async (c) => c.json(await service.version(c.get('viewer'), id(c.req.param('id')))))
  api.put('/:id/draft', async (c) =>
    c.json(
      await service.saveDraft(
        c.get('viewer'),
        id(c.req.param('id')),
        draftInputSchema.parse(await c.req.json()),
      ),
    ),
  )
  api.post('/:id/publish', async (c) => c.json(await service.publish(c.get('viewer'), id(c.req.param('id')))))
  return api
}
