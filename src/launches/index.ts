import { Hono } from 'hono'
import { z } from 'zod'
import type { AuthEnv } from '../auth/middleware.js'
import type { Pool } from '../db/pool.js'
import { LaunchStore, launchKeys } from './store.js'

const bodySchema = z.object({ enabled: z.boolean() })

export function createLaunchesApi(store: LaunchStore): Hono<AuthEnv> {
  const api = new Hono<AuthEnv>()
  api.use('*', async (c, next) => {
    const roles = c.get('viewer').roles
    if (!roles.some((role) => role === 'people_team' || role === 'admin'))
      return c.json({ error: 'forbidden' }, 403)
    await next()
  })
  api.get('/', async (c) => c.json({ launches: await store.all() }))
  api.put('/:key', async (c) => {
    const key = z.enum(launchKeys).safeParse(c.req.param('key'))
    const body = bodySchema.safeParse(await c.req.json().catch(() => null))
    if (!key.success || !body.success) return c.json({ error: 'invalid_input' }, 400)
    await store.set(key.data, body.data.enabled, c.get('viewer').personId)
    return c.json({ launches: await store.all() })
  })
  return api
}

export function createLaunchesModule(deps: { pool: Pool }) {
  const store = new LaunchStore(deps.pool)
  return { store, routes: createLaunchesApi(store) }
}

export type LaunchesModule = ReturnType<typeof createLaunchesModule>
