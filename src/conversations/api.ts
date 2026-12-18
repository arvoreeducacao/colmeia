import { createHash, timingSafeEqual } from 'node:crypto'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { z } from 'zod'
import { ModelGatewayError } from '../agents/gateway.js'
import type { AuthEnv } from '../auth/middleware.js'
import {
  ConversationsError,
  type ConversationsErrorCode,
  type ConversationsService,
  periodSchema,
} from './service.js'

const errorStatus: Record<ConversationsErrorCode, ContentfulStatusCode> = {
  not_found: 404,
  forbidden: 403,
  invalid_state: 409,
  invalid_input: 400,
}

function handleError(error: unknown): { status: ContentfulStatusCode; body: { error: string } } {
  if (error instanceof ConversationsError)
    return { status: errorStatus[error.code], body: { error: error.code } }
  if (error instanceof ModelGatewayError) return { status: 503, body: { error: 'agent_unavailable' } }
  if (error instanceof z.ZodError) return { status: 400, body: { error: 'invalid_input' } }
  throw error
}

export const HOOK_BODY_LIMIT = 1024 * 1024

const idSchema = z.uuid()
const draftSchema = z.object({ definition: z.unknown() })
const materialSchema = z.object({ material: z.string().trim().min(20).max(60_000) })

export function createConversationsApi(service: ConversationsService): Hono<AuthEnv> {
  const api = new Hono<AuthEnv>()
  api.use('*', bodyLimit({ maxSize: 256 * 1024 }))
  api.onError((error, c) => {
    const { status, body } = handleError(error)
    return c.json(body, status)
  })
  const period = (value: string | undefined) => periodSchema.parse(value ?? undefined)

  api.get('/rubric', async (c) => c.json(await service.rubric()))
  api.put('/rubric/draft', async (c) => {
    const { definition } = draftSchema.parse(await c.req.json())
    return c.json(await service.saveDraft(c.get('viewer'), definition))
  })
  api.post('/rubric/draft/ai', async (c) => {
    const { material } = materialSchema.parse(await c.req.json())
    return c.json(await service.draftFromMaterial(c.get('viewer'), material))
  })
  api.post('/rubric/publish', async (c) => c.json(await service.publish(c.get('viewer'))))

  api.get('/leaders', async (c) =>
    c.json(await service.leaders(c.get('viewer'), period(c.req.query('period')))),
  )
  api.get('/leaders/:id', async (c) => {
    const id = idSchema.parse(c.req.param('id'))
    return c.json(await service.leader(c.get('viewer'), id, period(c.req.query('period'))))
  })
  api.get('/mine', async (c) => c.json(await service.mine(c.get('viewer'), period(c.req.query('period')))))
  api.get('/alerts', async (c) => c.json({ alerts: await service.alerts(c.get('viewer')) }))
  api.post('/alerts/:id/seen', async (c) => {
    await service.markAlertSeen(c.get('viewer'), idSchema.parse(c.req.param('id')))
    return c.json({ ok: true })
  })
  api.get('/notes', async (c) => {
    const personId = idSchema.parse(c.req.query('personId'))
    return c.json({ notes: await service.notes(c.get('viewer'), personId) })
  })
  api.post('/notes', async (c) => c.json(await service.writeNote(c.get('viewer'), await c.req.json()), 201))
  api.put('/notes/:id', async (c) => {
    const id = idSchema.parse(c.req.param('id'))
    return c.json(await service.updateNote(c.get('viewer'), id, await c.req.json()))
  })
  api.delete('/notes/:id', async (c) => {
    await service.deleteNote(c.get('viewer'), idSchema.parse(c.req.param('id')))
    return c.json({ ok: true })
  })
  api.get('/:id', async (c) => {
    const id = idSchema.parse(c.req.param('id'))
    return c.json(await service.conversation(c.get('viewer'), id))
  })
  return api
}

const digest = (value: string) => createHash('sha256').update(value).digest()

export function bearerMatches(header: string | undefined, token: string): boolean {
  const presented = header?.startsWith('Bearer ') ? header.slice(7).trim() : ''
  return presented.length > 0 && timingSafeEqual(digest(presented), digest(token))
}

export function createConversationHooks(service: ConversationsService, token: string): Hono {
  const hooks = new Hono()
  hooks.use('*', async (c, next) => {
    if (!bearerMatches(c.req.header('authorization'), token)) return c.json({ error: 'unauthorized' }, 401)
    await next()
  })
  hooks.use('*', bodyLimit({ maxSize: HOOK_BODY_LIMIT }))
  hooks.onError((error, c) => {
    if (error instanceof z.ZodError) {
      const issues = error.issues
        .slice(0, 10)
        .map((issue) => ({ path: issue.path.join('.'), code: issue.code }))
      console.warn('conversation ingest refused', JSON.stringify(issues))
      return c.json({ error: 'invalid_input', issues }, 400)
    }
    const { status, body } = handleError(error)
    return c.json(body, status)
  })
  hooks.get('/rubric', async (c) => {
    const rubric = await service.effectiveForRecorder()
    if (!rubric) return c.json({ error: 'no_rubric' }, 404)
    return c.json({ version: rubric.version, definition: rubric.definition })
  })
  hooks.post('/', async (c) => {
    const result = await service.ingest(await c.req.json())
    return c.json(result, result.status === 'ignored' ? 202 : 200)
  })
  return hooks
}
