import type { Pool } from '../db/pool.js'
import type { FieldVault } from '../security/vault.js'
import { loadGupyConfig } from './client.js'
import { createGupyHiringPace, createGupyHistory, createGupyOpeningHistory } from './history.js'
import { createGupyRoutes } from './routes.js'
import { GupyService } from './service.js'
import { createPostgresGupyStore } from './store.js'

export function createGupyModule(deps: { pool: Pool; vault: FieldVault; env?: NodeJS.ProcessEnv }) {
  const service = new GupyService({
    store: createPostgresGupyStore(deps.pool, deps.vault),
    config: loadGupyConfig(deps.env),
  })
  return {
    service,
    openingHistory: createGupyOpeningHistory(deps.pool),
    hiringPace: createGupyHiringPace(deps.pool),
    routes: createGupyRoutes(service, createGupyHistory(deps.pool, deps.vault)),
    start: () => service.schedule(),
  }
}

export type GupyModule = ReturnType<typeof createGupyModule>
