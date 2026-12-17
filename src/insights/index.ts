import type { Pool } from '../db/pool.js'
import { createInsightsApi } from './api.js'
import { type InsightsDeps, InsightsService } from './service.js'
import { createPostgresInsightStore } from './store.js'

export function createInsightsModule(deps: Omit<InsightsDeps, 'store'> & { pool: Pool }) {
  const { pool, ...rest } = deps
  const service = new InsightsService({ ...rest, store: createPostgresInsightStore(pool) })
  return {
    service,
    routes: createInsightsApi(service),
    start: () => service.start(),
  }
}

export type InsightsModule = ReturnType<typeof createInsightsModule>
