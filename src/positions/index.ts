import type { Hono } from 'hono'
import type { AuthEnv } from '../auth/middleware.js'
import { createPositionsApi } from './api.js'
import { type MergeDeps, MergeService } from './merge-service.js'
import { type PositionsDeps, PositionsService } from './service.js'

export type { AccessItem, TrackItem } from './model.js'

export function createPositionsModule(
  deps: PositionsDeps & Omit<MergeDeps, 'core' | 'uses'> & { core: MergeDeps['core'] },
): {
  routes: Hono<AuthEnv>
  service: PositionsService
} {
  const service = new PositionsService(deps)
  const merges = new MergeService({
    core: deps.core,
    merges: deps.merges,
    uses: () => service.uses(),
    openRequests: deps.openRequests,
    writePackage: deps.writePackage,
    writeOwnPackages: deps.writeOwnPackages,
    writeTrackPositions: deps.writeTrackPositions,
  })
  return { routes: createPositionsApi({ service, merges, catalog: deps.catalog }), service }
}
