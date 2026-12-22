import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'
import { AgentActionLog } from '../agents/actions.js'
import type { AuthEnv } from '../auth/middleware.js'
import type { Pool } from '../db/pool.js'
import { type StandoutDeps, StandoutError, StandoutService } from './service.js'
import { FORBIDDEN_TOPIC } from './settings.js'
import { StandoutStore } from './store.js'

export function createStandoutApi(service: StandoutService): Hono<AuthEnv> {
  const api = new Hono<AuthEnv>()
  api.use('*', bodyLimit({ maxSize: 16 * 1024 }))
  api.onError((error, c) => {
    if (error instanceof StandoutError)
      return c.json({ error: error.code }, error.code === 'forbidden' ? 403 : 404)
    if (error instanceof z.ZodError)
      return error.issues.some((issue) => issue.message === FORBIDDEN_TOPIC)
        ? c.json({ error: FORBIDDEN_TOPIC }, 422)
        : c.json({ error: 'invalid_input' }, 400)
    throw error
  })
  const personOf = (value: string) => {
    const id = z.uuid().safeParse(value)
    if (!id.success) throw new StandoutError('not_found')
    return id.data
  }
  const bodyOf = (json: Promise<unknown>) => json.catch(() => null)
  api.get('/settings', async (c) => c.json(await service.settings(c.get('viewer'))))
  api.put('/settings', async (c) =>
    c.json(await service.saveSettings(c.get('viewer'), await bodyOf(c.req.json()))),
  )
  api.get('/waiting', async (c) => c.json({ people: await service.waiting(c.get('viewer')) }))
  api.get('/people/:personId', async (c) =>
    c.json(await service.view(c.get('viewer'), personOf(c.req.param('personId')))),
  )
  api.put('/people/:personId/answer', async (c) =>
    c.json(
      await service.answer(c.get('viewer'), personOf(c.req.param('personId')), await bodyOf(c.req.json())),
    ),
  )
  return api
}

export function createStandoutModule(deps: Omit<StandoutDeps, 'store' | 'actions'> & { pool: Pool }) {
  const { pool, ...rest } = deps
  const service = new StandoutService({
    ...rest,
    store: new StandoutStore(pool),
    actions: new AgentActionLog(pool),
  })
  return { service, routes: createStandoutApi(service), start: () => service.start() }
}

export type StandoutModule = ReturnType<typeof createStandoutModule>
