import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { z } from 'zod'
import { AgentActionLog } from '../agents/actions.js'
import { type ModelGateway, ModelGatewayError } from '../agents/gateway.js'
import type { AuthEnv } from '../auth/middleware.js'
import type { CoreStore } from '../core/store.js'
import type { Pool } from '../db/pool.js'
import type { FieldVault } from '../security/vault.js'
import type { SlackRequestHandler } from '../slack/door.js'
import { MemoryError, type MemoryErrorCode, MemoryService } from './service.js'
import { MEMORY_PREFIX, memoryText } from './slack.js'
import { MemoryStore } from './store.js'

const errorStatus: Record<MemoryErrorCode, ContentfulStatusCode> = {
  not_found: 404,
  forbidden: 403,
  memory_refused: 422,
  too_many: 409,
}

export function createMemoryApi(service: MemoryService): Hono<AuthEnv> {
  const api = new Hono<AuthEnv>()
  api.use('*', bodyLimit({ maxSize: 8 * 1024 }))
  api.onError((error, c) => {
    if (error instanceof MemoryError)
      return c.json(
        error.reason ? { error: error.code, reason: error.reason } : { error: error.code },
        errorStatus[error.code],
      )
    if (error instanceof z.ZodError) return c.json({ error: 'invalid_input' }, 400)
    throw error
  })
  const personOf = (value: string | undefined) => z.uuid().parse(value)
  api.get('/:personId', async (c) =>
    c.json(await service.view(c.get('viewer'), personOf(c.req.param('personId')))),
  )
  api.post('/:personId/notes', async (c) =>
    c.json(await service.add(c.get('viewer'), personOf(c.req.param('personId')), await c.req.json()), 201),
  )
  api.delete('/:personId/notes/:id', async (c) =>
    c.json(
      await service.remove(
        c.get('viewer'),
        personOf(c.req.param('personId')),
        z.uuid().parse(c.req.param('id')),
      ),
    ),
  )
  api.post('/:personId/notes/:id/restore', async (c) =>
    c.json(
      await service.restore(
        c.get('viewer'),
        personOf(c.req.param('personId')),
        z.uuid().parse(c.req.param('id')),
      ),
    ),
  )
  return api
}

export function createMemorySlackHandler(service: MemoryService): SlackRequestHandler {
  const done = { status: 'answered', forget: true, messages: [] }
  return {
    kind: 'preference',
    prefix: MEMORY_PREFIX,
    start: (viewer, text) => service.fromSlack(viewer, text),
    reply: async () => done,
    choose: async () => done,
    update: async () => null,
    awaitingReply: async () => false,
    failure: (error) =>
      error instanceof ModelGatewayError || error instanceof MemoryError
        ? { text: memoryText.unavailable }
        : null,
  }
}

export type MemoryModuleDeps = {
  pool: Pool
  core: Pick<CoreStore, 'getPerson' | 'listEvents'>
  vault: FieldVault
  gateway: ModelGateway
  baseUrl: string
  now?: () => Date
  timeZone?: string
}

export function createMemoryModule(deps: MemoryModuleDeps) {
  const service = new MemoryService({
    store: new MemoryStore(deps.pool),
    core: deps.core,
    vault: deps.vault,
    gateway: deps.gateway,
    actions: new AgentActionLog(deps.pool),
    baseUrl: deps.baseUrl,
    now: deps.now,
    timeZone: deps.timeZone,
  })
  return {
    service,
    routes: createMemoryApi(service),
    brief: (personId: string) => service.brief(personId),
    slackHandler: () => createMemorySlackHandler(service),
  }
}

export type MemoryModule = ReturnType<typeof createMemoryModule>
