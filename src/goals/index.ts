import { AgentActionLog } from '../agents/actions.js'
import type { ModelGateway } from '../agents/gateway.js'
import type { CoreStore } from '../core/store.js'
import type { Pool } from '../db/pool.js'
import type { ReviewEvidenceSource } from '../reviews/performance/service.js'
import type { SlackDirect } from '../slack/web-api.js'
import { createGoalsApi } from './api.js'
import { GoalsService } from './service.js'
import { GoalStore } from './store.js'

export type GoalsModuleDeps = {
  pool: Pool
  core: CoreStore
  gateway: ModelGateway
  evidence: Pick<ReviewEvidenceSource, 'reviewEvidenceOf'>
  slack?: { direct: SlackDirect } | null
  baseUrl: string
  now?: () => Date
  timeZone?: string
}

export function createGoalsModule(deps: GoalsModuleDeps) {
  const service = new GoalsService({
    store: new GoalStore(deps.pool),
    core: deps.core,
    gateway: deps.gateway,
    actions: new AgentActionLog(deps.pool),
    evidence: deps.evidence,
    slack: deps.slack,
    baseUrl: deps.baseUrl,
    now: deps.now,
    timeZone: deps.timeZone,
  })
  return {
    service,
    routes: createGoalsApi(service),
    start: () => service.startTicker(),
  }
}

export type GoalsModule = ReturnType<typeof createGoalsModule>
