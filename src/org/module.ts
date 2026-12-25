import type { Hono } from 'hono'
import type { AuthEnv } from '../auth/middleware.js'
import type { Pool } from '../db/pool.js'
import { createOrgApi } from './api.js'
import { PostgresOfficePlans } from './plan-store.js'
import type { RoomCalendar } from './room-calendar.js'
import { PostgresRoomHolds } from './room-holds.js'
import type { OrgSource } from './source.js'

export type OrgModule = { routes: Hono<AuthEnv> }

export type OrgModuleDeps = {
  pool: Pool
  core: OrgSource
  roomCalendar: RoomCalendar | null
  timeZone?: string
}

export function createOrgModule({ pool, core, roomCalendar, timeZone }: OrgModuleDeps): OrgModule {
  return {
    routes: createOrgApi({
      source: core,
      plans: new PostgresOfficePlans(pool),
      roomCalendar,
      roomHolds: new PostgresRoomHolds(pool),
      timeZone,
    }),
  }
}
