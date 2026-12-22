import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { z } from 'zod'
import { AgentActionLog } from '../agents/actions.js'
import type { ModelGateway } from '../agents/gateway.js'
import type { AuthEnv } from '../auth/middleware.js'
import type { CoreStore } from '../core/store.js'
import type { Pool } from '../db/pool.js'
import type { Launches } from '../launches/store.js'
import type { FieldVault } from '../security/vault.js'
import type { SlackRequestHandler } from '../slack/door.js'
import {
  FEEDBACK_PREFIX,
  FeedbackError,
  type FeedbackErrorCode,
  FeedbackService,
  type FeedbackSlack,
  type HeardSource,
} from './service.js'
import { PeerFeedbackStore } from './store.js'

const errorStatus: Record<FeedbackErrorCode, ContentfulStatusCode> = {
  not_found: 404,
  forbidden: 403,
  invalid_input: 400,
  not_launched: 409,
  too_late: 409,
}

export function createFeedbackApi(service: FeedbackService): Hono<AuthEnv> {
  const api = new Hono<AuthEnv>()
  api.use('*', bodyLimit({ maxSize: 16 * 1024 }))
  api.onError((error, c) => {
    if (error instanceof FeedbackError) return c.json({ error: error.code }, errorStatus[error.code])
    if (error instanceof z.ZodError) return c.json({ error: 'invalid_input' }, 400)
    throw error
  })
  api.get('/mine', async (c) => c.json(await service.mine(c.get('viewer'))))
  api.get('/people/:id', async (c) =>
    c.json(await service.receivedBy(c.get('viewer'), z.uuid().parse(c.req.param('id')))),
  )
  api.get('/waiting', async (c) => c.json({ count: await service.waitingCount(c.get('viewer')) }))
  api.post('/ask', async (c) => c.json(await service.ask(c.get('viewer'), await c.req.json()), 201))
  api.post('/offer', async (c) => c.json(await service.offer(c.get('viewer'), await c.req.json()), 201))
  api.post('/:id/decide', async (c) => {
    const id = z.uuid().parse(c.req.param('id'))
    return c.json(await service.decide(c.get('viewer'), id, await c.req.json()))
  })
  api.post('/heard/:id/decide', async (c) => {
    const id = z.uuid().parse(c.req.param('id'))
    return c.json(await service.decideHeard(c.get('viewer'), id, await c.req.json()))
  })
  return api
}

const idOf = (subjectRef: string) => subjectRef.slice(FEEDBACK_PREFIX.length)

export function createFeedbackSlackHandler(service: FeedbackService): SlackRequestHandler {
  return {
    kind: 'feedback',
    prefix: FEEDBACK_PREFIX,
    start: (viewer, text) => service.start(viewer, text),
    reply: (viewer, subjectRef, text) => service.reply(viewer, idOf(subjectRef), text),
    choose: (viewer, subjectRef, choice) => service.choose(viewer, idOf(subjectRef), choice),
    update: async () => null,
    awaitingReply: (subjectRef) => service.awaitingReply(idOf(subjectRef)),
    failure: () => null,
  }
}

export type FeedbackModuleDeps = {
  heard: HeardSource
  pool: Pool
  core: CoreStore
  vault: FieldVault
  gateway: ModelGateway
  launches: Launches
  slack?: FeedbackSlack | null
  baseUrl: string
  now?: () => Date
}

export function createFeedbackModule(deps: FeedbackModuleDeps) {
  const service = new FeedbackService({
    heard: deps.heard,
    store: new PeerFeedbackStore(deps.pool),
    core: deps.core,
    vault: deps.vault,
    gateway: deps.gateway,
    actions: new AgentActionLog(deps.pool),
    launches: deps.launches,
    slack: deps.slack,
    baseUrl: deps.baseUrl,
    now: deps.now,
  })
  let timer: ReturnType<typeof setInterval> | null = null
  return {
    service,
    routes: createFeedbackApi(service),
    slackHandler: () => createFeedbackSlackHandler(service),
    start() {
      if (timer) return
      timer = setInterval(() => {
        Promise.all([service.sendPending(), service.eraseDiscarded()]).catch((error: unknown) =>
          console.error('peer feedback tick failed', error instanceof Error ? error.message : error),
        )
      }, 5 * 60_000)
      timer.unref()
    },
  }
}

export type FeedbackModule = ReturnType<typeof createFeedbackModule>
