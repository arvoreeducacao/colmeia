import type { Hono } from 'hono'
import type { AuthEnv } from '../auth/middleware.js'
import type { Pool } from '../db/pool.js'
import { createOrgApi } from './api.js'
import { PostgresOfficePlans } from './plan-store.js'
import type { OrgSource } from './source.js'

export type OrgModule = { routes: Hono<AuthEnv> }

export function createOrgModule({ pool, core }: { pool: Pool; core: OrgSource }): OrgModule {
  return { routes: createOrgApi({ source: core, plans: new PostgresOfficePlans(pool) }) }
}
