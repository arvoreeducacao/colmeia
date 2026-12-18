import type { Pool } from '../db/pool.js'
import { loadGupyConfig } from './client.js'
import { createGupyRoutes } from './routes.js'
import { GupyService } from './service.js'
import { createPostgresGupyStore } from './store.js'

export function createGupyModule(deps: { pool: Pool; env?: NodeJS.ProcessEnv }) {
  const service = new GupyService({
    store: createPostgresGupyStore(deps.pool),
    config: loadGupyConfig(deps.env),
  })
  return {
    service,
    routes: createGupyRoutes(service),
    start: () => service.schedule(),
  }
}

export type GupyModule = ReturnType<typeof createGupyModule>
