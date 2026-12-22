import { randomUUID } from 'node:crypto'
import { type Context, Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { stream } from 'hono/streaming'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { z } from 'zod'
import { ModelGatewayError } from '../../agents/gateway.js'
import type { AuthEnv } from '../../auth/middleware.js'
import { isPeopleTeam } from '../../flows/policy.js'
import { RecruitingError, viewerReader } from '../context.js'
import type { CallBoardRow } from './board.js'
import { scenarioInputSchema } from './call-prompts.js'
import type { CallsService } from './calls.js'
import { exerciseInputSchema } from './exercise-rules.js'
import { type CallPlans, callPlanSchema } from './plan.js'
import { trialRateLimit } from './rate-limit.js'
import type { TrialStore } from './store.js'
import type { TeamAveragesReader } from './team-averages.js'
import { PERSONA_MODEL_ID, VoiceRequestError, VoiceUnavailableError } from './voice.js'

const errorStatus: Record<RecruitingError['code'], ContentfulStatusCode> = {
  not_found: 404,
  forbidden: 403,
  invalid_state: 409,
  invalid_input: 400,
  duplicate: 409,
  no_slot: 409,
  in_use: 423,
  unprocessable: 422,
}

function onError(error: Error, c: Context) {
  if (error instanceof RecruitingError) return c.json({ error: error.code }, errorStatus[error.code])
  if (error instanceof z.ZodError || error instanceof SyntaxError)
    return c.json({ error: 'invalid_input' }, 400)
  if (error instanceof VoiceUnavailableError || error instanceof ModelGatewayError) {
    return c.json({ error: 'call_unavailable' }, 503)
  }
  if (error instanceof VoiceRequestError) {
    console.error('recruiting voice provider failed', error.message)
    return c.json({ error: 'call_unavailable' }, 502)
  }
  throw error
}

const stepParam = (value: string) => z.coerce.number().int().min(1).max(10).parse(value)
const testSchema = z.object({ content: z.string().max(20_000) })
const finishSchema = z.object({
  callId: z.uuid(),
  conversationId: z.string().trim().min(1).max(200).nullable(),
})

export function createTrialPublicRoutes(calls: CallsService): Hono {
  const api = new Hono()
  api.use('*', bodyLimit({ maxSize: 16 * 1024 }))
  api.onError(onError)
  api.use('/:token/*', trialRateLimit())
  api.get('/:token', async (c) => c.json(await calls.overview(c.req.param('token'))))
  api.get('/:token/data', async (c) => c.json(await calls.storedData(c.req.param('token'))))
  api.delete('/:token/data', async (c) => {
    await calls.erase(c.req.param('token'))
    return c.json({ erased: true })
  })
  api.post('/:token/consent', async (c) => {
    await calls.consent(c.req.param('token'))
    return c.json({ consented: true })
  })
  api.post('/:token/calls/:step/start', async (c) =>
    c.json(await calls.startCall(c.req.param('token'), stepParam(c.req.param('step')))),
  )
  api.post('/:token/calls/:step/finish', async (c) => {
    const input = finishSchema.parse(await c.req.json())
    return c.json(await calls.finishCall(c.req.param('token'), stepParam(c.req.param('step')), input))
  })
  api.post('/:token/exercise/tests', async (c) => {
    const { content } = testSchema.parse(await c.req.json())
    return c.json(await calls.submitTest(c.req.param('token'), content), 202)
  })
  api.post('/:token/exercise/tests/:testNo/deliver', async (c) =>
    c.json(await calls.deliverTest(c.req.param('token'), stepParam(c.req.param('testNo')))),
  )
  return api
}

const chunk = (id: string, delta: Record<string, string>, finish: string | null) =>
  `data: ${JSON.stringify({
    id,
    object: 'chat.completion.chunk',
    created: Math.floor(Date.now() / 1000),
    model: PERSONA_MODEL_ID,
    choices: [{ index: 0, delta, finish_reason: finish }],
  })}\n\n`

export function createTrialHookRoutes(calls: CallsService): Hono {
  const api = new Hono()
  api.use('*', bodyLimit({ maxSize: 256 * 1024 }))
  api.onError(onError)
  api.post('/llm/chat/completions', async (c) => {
    const body = z.record(z.string(), z.unknown()).parse(await c.req.json())
    const turns = calls.personaTurn(c.req.header('authorization'), body)[Symbol.asyncIterator]()
    const first = await turns.next()
    const id = `chatcmpl-${randomUUID()}`
    if (body.stream === false) {
      let text = first.done ? '' : first.value
      for (let next = await turns.next(); !next.done; next = await turns.next()) text += next.value
      return c.json({
        id,
        object: 'chat.completion',
        created: Math.floor(Date.now() / 1000),
        model: PERSONA_MODEL_ID,
        choices: [{ index: 0, message: { role: 'assistant', content: text }, finish_reason: 'stop' }],
      })
    }
    c.header('content-type', 'text/event-stream')
    c.header('cache-control', 'no-cache')
    return stream(c, async (out) => {
      await out.write(chunk(id, { role: 'assistant' }, null))
      try {
        if (!first.done) await out.write(chunk(id, { content: first.value }, null))
        for (let next = await turns.next(); !next.done; next = await turns.next()) {
          await out.write(chunk(id, { content: next.value }, null))
        }
      } catch (error) {
        console.error('recruiting persona turn failed', error instanceof Error ? error.message : error)
      }
      await out.write(chunk(id, {}, 'stop'))
      await out.write('data: [DONE]\n\n')
    })
  })
  return api
}

export function createTrialPeopleRoutes(
  calls: CallsService,
  store: TrialStore,
  board: () => Promise<CallBoardRow[]>,
  plans: CallPlans,
  teamAverages: TeamAveragesReader,
): Hono<AuthEnv> {
  const api = new Hono<AuthEnv>()
  api.use('*', bodyLimit({ maxSize: 64 * 1024 }))
  api.onError(onError)
  api.use('*', async (c, next) => {
    if (!isPeopleTeam(c.get('viewer'))) return c.json({ error: 'forbidden' }, 403)
    await next()
  })
  api.get('/board', async (c) => c.json({ rows: await board() }))
  api.get('/team-averages', async (c) => c.json(await teamAverages()))
  api.get('/plans', async (c) => c.json({ openings: await plans.list() }))
  api.put('/plans/:openingId', async (c) => {
    const input = callPlanSchema.parse(await c.req.json())
    const openingId = z.uuid().parse(c.req.param('openingId'))
    return c.json({ plan: await plans.save(openingId, input, c.get('viewer').personId) })
  })
  api.get('/scenarios', async (c) => c.json({ scenarios: await store.listScenarios() }))
  api.post('/scenarios', async (c) => {
    const input = scenarioInputSchema.parse(await c.req.json())
    return c.json({ scenario: await store.addScenario(input) }, 201)
  })
  api.delete('/scenarios/:id', async (c) => {
    const id = z.uuid().parse(c.req.param('id'))
    if (!(await store.setScenarioStatus(id, 'archived'))) return c.json({ error: 'not_found' }, 404)
    return c.json({ archived: true })
  })
  api.get('/exercises', async (c) => c.json({ exercises: await store.listExercises() }))
  api.post('/exercises', async (c) => {
    const input = exerciseInputSchema.parse(await c.req.json())
    return c.json({ exercise: await store.addExercise(input) }, 201)
  })
  api.delete('/exercises/:id', async (c) => {
    const id = z.uuid().parse(c.req.param('id'))
    if (!(await store.setExerciseStatus(id, 'archived'))) return c.json({ error: 'not_found' }, 404)
    return c.json({ archived: true })
  })
  api.get('/trials/:id/exercise', async (c) => {
    const id = z.uuid().parse(c.req.param('id'))
    return c.json({ exercise: await calls.reviewExercise(id, viewerReader(c.get('viewer'), 'trial_review')) })
  })
  api.get('/trials/:id/calls', async (c) => {
    const id = z.uuid().parse(c.req.param('id'))
    const steps = await calls.review(id, viewerReader(c.get('viewer'), 'trial_review'))
    if (!steps) return c.json({ error: 'not_found' }, 404)
    return c.json({ steps })
  })
  api.get('/trials/:id/calls/:callId/audio', async (c) => {
    const audio = await calls.audio(z.uuid().parse(c.req.param('id')), z.uuid().parse(c.req.param('callId')))
    if (!audio?.body) return c.json({ error: 'not_found' }, 404)
    return new Response(audio.body, {
      headers: {
        'content-type': audio.headers.get('content-type') ?? 'audio/mpeg',
        'cache-control': 'private, no-store',
      },
    })
  })
  return api
}
