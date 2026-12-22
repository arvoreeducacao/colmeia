import type { CoreStore } from '../core/store.js'
import type { Pool } from '../db/pool.js'
import type { FieldVault } from '../security/vault.js'
import { createPastReviewRoutes } from './routes.js'
import { PastReviewService } from './service.js'
import { PastReviewStore } from './store.js'

export function createPastReviewsModule(deps: { pool: Pool; core: CoreStore; vault: FieldVault }) {
  const service = new PastReviewService({
    store: new PastReviewStore(deps.pool),
    core: deps.core,
    vault: deps.vault,
  })
  return { service, routes: createPastReviewRoutes(service) }
}

export type PastReviewsModule = ReturnType<typeof createPastReviewsModule>
