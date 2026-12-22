import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { z } from 'zod'
import { ModelGatewayError } from '../agents/gateway.js'
import type { AuthEnv } from '../auth/middleware.js'
import type { Viewer } from '../core/types.js'
import { type FlowEngine, FlowError, type FlowErrorCode } from './engine.js'
import { flowKindSchema, flowKinds } from './model.js'
import { DuplicateTemplateName, type FlowTemplateStore } from './template-store.js'

const errorStatus: Record<FlowErrorCode, ContentfulStatusCode> = {
  not_found: 404,
  forbidden: 403,
  invalid_state: 409,
  invalid_input: 400,
  no_template: 409,
  unknown_action: 422,
  agents_off: 503,
}

function handleError(error: unknown) {
  if (error instanceof FlowError) {
    const body =
      error.details === undefined ? { error: error.code } : { error: error.code, details: error.details }
    return { status: errorStatus[error.code], body }
  }
  if (error instanceof DuplicateTemplateName)
    return { status: 409 as const, body: { error: 'duplicate_name' } }
  if (error instanceof ModelGatewayError)
    return { status: 503 as const, body: { error: 'agent_unavailable' } }
  if (error instanceof z.ZodError) return { status: 400 as const, body: { error: 'invalid_input' } }
  throw error
}

const reasonSchema = z.object({ reason: z.string().trim().min(3).max(2000) })
const noteSchema = z.object({
  note: z.string().trim().max(1000).nullable().optional(),
  confirmed: z.boolean().optional(),
})
const newTemplateSchema = z.object({
  kind: flowKindSchema,
  name: z.string().trim().min(1).max(80),
  from: z.uuid().nullable().optional(),
})
const draftSchema = z.object({ definition: z.unknown() })
const testSchema = z.object({ limit: z.number().int().min(1).max(10).optional() })
const dismissSchema = z.object({ text: z.string().trim().min(1).max(240) })
const newRequestSchema = z.object({
  kind: flowKindSchema,
  text: z.string().trim().min(3).max(4000),
  personId: z.uuid().nullable().optional(),
})
const importItemsSchema = z.array(z.string().trim().min(1).max(120)).max(30)
const importSchema = z.object({
  kind: flowKindSchema,
  templateId: z.uuid(),
  ref: z
    .string()
    .trim()
    .regex(/^[a-z0-9][a-z0-9:_-]{2,99}$/),
  title: z.string().trim().min(3).max(200),
  text: z.string().trim().min(3).max(4000),
  anchorDate: z.iso.date().nullable(),
  personId: z.uuid().nullable().optional(),
  steps: z
    .array(
      z
        .object({ key: z.string().min(1).max(40), done: importItemsSchema, open: importItemsSchema })
        .refine((step) => step.done.length + step.open.length > 0, { message: 'a step needs an item' }),
    )
    .min(1)
    .max(40),
})
const listSchema = z.object({
  kind: flowKindSchema.optional(),
  open: z.enum(['true', 'false']).optional(),
})

export function createFlowsApi(deps: { engine: FlowEngine; templates: FlowTemplateStore }): Hono<AuthEnv> {
  const { engine, templates } = deps
  const api = new Hono<AuthEnv>()
  api.use('*', bodyLimit({ maxSize: 512 * 1024 }))
  api.onError((error, c) => {
    const handled = handleError(error)
    return c.json(handled.body, handled.status)
  })
  const viewerOf = (c: { get(key: 'viewer'): Viewer }) => c.get('viewer')
  const body = async <T>(c: { req: { json(): Promise<unknown> } }, schema: z.ZodType<T>) =>
    schema.parse(await c.req.json().catch(() => ({})))

  api.get('/templates', async (c) => {
    const viewer = viewerOf(c)
    if (!viewer.roles.some((role) => role === 'people_team' || role === 'admin')) {
      throw new FlowError('forbidden', 'only the people team manages flow templates')
    }
    const all = await templates.list()
    return c.json({
      kinds: flowKinds.map((kind) => ({
        kind,
        templates: all.filter((template) => template.kind === kind),
        actions: engine.actionsOf(kind),
      })),
    })
  })

  api.post('/templates', async (c) => {
    const input = await body(c, newTemplateSchema)
    const template = await engine.createTemplate(viewerOf(c), { ...input, from: input.from ?? null })
    return c.json(template, 201)
  })

  api.get('/templates/:id', async (c) => c.json(await engine.requireTemplate(viewerOf(c), c.req.param('id'))))

  api.put('/templates/:id/draft', async (c) => {
    const { definition } = await body(c, draftSchema)
    return c.json(await engine.saveDraft(viewerOf(c), c.req.param('id'), definition))
  })

  api.post('/templates/:id/publish', async (c) =>
    c.json(await engine.publish(viewerOf(c), c.req.param('id'))),
  )

  api.post('/templates/:id/test', async (c) => {
    const { limit } = await body(c, testSchema)
    return c.json({ tests: await engine.testDraft(viewerOf(c), c.req.param('id'), limit ?? 4) })
  })

  api.post('/templates/:id/suggestions', async (c) =>
    c.json({ suggestions: await engine.suggestions(viewerOf(c), c.req.param('id')) }),
  )

  api.post('/templates/:id/suggestions/dismiss', async (c) => {
    const { text } = await body(c, dismissSchema)
    await engine.dismissSuggestion(viewerOf(c), c.req.param('id'), text)
    return c.body(null, 204)
  })

  api.delete('/templates/:id', async (c) => {
    await engine.archive(viewerOf(c), c.req.param('id'))
    return c.body(null, 204)
  })

  api.get('/requests', async (c) => {
    const filter = listSchema.parse(c.req.query())
    const requests = await engine.list(viewerOf(c), {
      kind: filter.kind,
      open: filter.open === undefined ? undefined : filter.open === 'true',
    })
    return c.json({ requests })
  })

  api.post('/requests', async (c) => {
    const input = await body(c, newRequestSchema)
    if (input.kind === 'offboarding' && input.personId === viewerOf(c).personId)
      throw new FlowError('forbidden', 'who leaves asks on their own page')
    const request = await engine.startFromViewer(viewerOf(c), { ...input, personId: input.personId ?? null })
    return c.json(await engine.view(viewerOf(c), request.id), 201)
  })

  api.post('/requests/import', async (c) => {
    const input = await body(c, importSchema)
    const request = await engine.importRequest(viewerOf(c), { ...input, personId: input.personId ?? null })
    return c.json(await engine.view(viewerOf(c), request.id), 201)
  })

  api.get('/requests/open', async (c) => c.json({ requests: await engine.openWithSteps(viewerOf(c)) }))

  api.get('/requests/:id', async (c) => c.json(await engine.view(viewerOf(c), c.req.param('id'))))

  api.post('/requests/:id/plan/approve', async (c) => {
    const id = c.req.param('id')
    await engine.approvePlan(viewerOf(c), id)
    return c.json(await engine.view(viewerOf(c), id))
  })

  api.post('/requests/:id/plan/reject', async (c) => {
    const id = c.req.param('id')
    const { reason } = await body(c, reasonSchema)
    await engine.rejectPlan(viewerOf(c), id, reason)
    return c.json(await engine.view(viewerOf(c), id))
  })

  api.post('/requests/:id/steps/:key/approve', async (c) => {
    const id = c.req.param('id')
    await engine.approveStep(viewerOf(c), id, c.req.param('key'))
    return c.json(await engine.view(viewerOf(c), id))
  })

  api.post('/requests/:id/steps/:key/reject', async (c) => {
    const id = c.req.param('id')
    const { reason } = await body(c, reasonSchema)
    await engine.rejectStep(viewerOf(c), id, c.req.param('key'), reason)
    return c.json(await engine.view(viewerOf(c), id))
  })

  api.post('/requests/:id/steps/:key/complete', async (c) => {
    const id = c.req.param('id')
    const { note, confirmed } = await body(c, noteSchema)
    await engine.completeStep(viewerOf(c), id, c.req.param('key'), note ?? null, { confirmed })
    return c.json(await engine.view(viewerOf(c), id))
  })

  api.post('/requests/:id/steps/:key/skip', async (c) => {
    const id = c.req.param('id')
    const { reason } = await body(c, reasonSchema)
    await engine.skipStep(viewerOf(c), id, c.req.param('key'), reason)
    return c.json(await engine.view(viewerOf(c), id))
  })

  api.post('/requests/:id/steps/:key/retry', async (c) => {
    const id = c.req.param('id')
    await engine.retryStep(viewerOf(c), id, c.req.param('key'))
    return c.json(await engine.view(viewerOf(c), id))
  })

  api.post('/requests/:id/cancel', async (c) => {
    const id = c.req.param('id')
    const { reason } = await body(c, reasonSchema)
    await engine.cancel(viewerOf(c), id, reason)
    return c.json(await engine.view(viewerOf(c), id))
  })

  return api
}
