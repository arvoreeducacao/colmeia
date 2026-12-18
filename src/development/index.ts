import { AgentActionLog } from '../agents/actions.js'
import type { ModelGateway } from '../agents/gateway.js'
import type { CoreStore } from '../core/store.js'
import type { Pool } from '../db/pool.js'
import type { ReviewEvidenceSource } from '../reviews/performance/service.js'
import type { FieldVault } from '../security/vault.js'
import type { SlackDirect } from '../slack/web-api.js'
import { createDevelopmentApi } from './api.js'
import { DevelopmentService, type TrackCatalog } from './service.js'
import { DevelopmentStore } from './store.js'

export type DevelopmentModuleDeps = {
  pool: Pool
  core: CoreStore
  vault: FieldVault
  gateway: ModelGateway
  evidence: ReviewEvidenceSource
  tracks: TrackCatalog
  slack?: { direct: SlackDirect } | null
  baseUrl: string
  now?: () => Date
  timeZone?: string
}

export function createDevelopmentModule(deps: DevelopmentModuleDeps) {
  const store = new DevelopmentStore(deps.pool)
  const service = new DevelopmentService({
    store,
    core: deps.core,
    vault: deps.vault,
    gateway: deps.gateway,
    actions: new AgentActionLog(deps.pool),
    evidence: deps.evidence,
    tracks: deps.tracks,
    slack: deps.slack,
    baseUrl: deps.baseUrl,
    now: deps.now,
    timeZone: deps.timeZone,
  })
  return {
    service,
    activePlanOf: async (personId: string) =>
      (await store.ofPerson(personId)).find((plan) => plan.status === 'active') ?? null,
    routes: createDevelopmentApi(service),
    listen: (events: CoreStore['events']) => service.listen(events),
    start: () => service.startTicker(),
  }
}

export type DevelopmentModule = ReturnType<typeof createDevelopmentModule>
