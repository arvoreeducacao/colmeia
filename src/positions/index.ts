import type { Hono } from 'hono'
import type { AuthEnv } from '../auth/middleware.js'
import { createPositionsApi } from './api.js'
import { type PositionsDeps, PositionsService } from './service.js'

export type { AccessItem, TrackItem } from './model.js'

export function createPositionsModule(deps: PositionsDeps): {
  routes: Hono<AuthEnv>
  service: PositionsService
} {
  const service = new PositionsService(deps)
  return { routes: createPositionsApi({ service, catalog: deps.catalog }), service }
}
