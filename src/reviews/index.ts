import { Hono } from 'hono'
import { AgentActionLog } from '../agents/actions.js'
import type { ModelGateway } from '../agents/gateway.js'
import type { AuthEnv } from '../auth/middleware.js'
import type { CoreStore } from '../core/store.js'
import type { Pool } from '../db/pool.js'
import type { FieldVault } from '../security/vault.js'
import { createComparisonApi, type InterviewSource } from './comparison.js'
import { createPerformanceApi } from './performance/api.js'
import { PerformanceService, type ReviewEvidenceSource } from './performance/service.js'
import { PerformanceStore } from './performance/store.js'
import { createProbationApi } from './probation/api.js'
import {
  type ActivitySource,
  type HiringSource,
  ProbationService,
  type ProbationSlack,
} from './probation/service.js'
import { createProbationSlackHandler } from './probation/slack.js'
import { ProbationStore } from './probation/store.js'

export type ReviewsModuleDeps = {
  pool: Pool
  core: CoreStore
  vault: FieldVault
  gateway: ModelGateway
  hiring: HiringSource
  interviews?: InterviewSource
  activity: ActivitySource & ReviewEvidenceSource
  evidence?: ReviewEvidenceSource
  slack?: ProbationSlack | null
  baseUrl: string
  now?: () => Date
  timeZone?: string
}

export function createReviewsModule(deps: ReviewsModuleDeps) {
  const probationStore = new ProbationStore(deps.pool)
  const probation = new ProbationService({
    store: probationStore,
    core: deps.core,
    vault: deps.vault,
    gateway: deps.gateway,
    actions: new AgentActionLog(deps.pool),
    hiring: deps.hiring,
    activity: deps.activity,
    slack: deps.slack,
    baseUrl: deps.baseUrl,
    now: deps.now,
    timeZone: deps.timeZone,
  })
  const inProbation = async (personId: string) => (await probationStore.openOfPerson(personId)) !== undefined
  const performance = new PerformanceService({
    store: new PerformanceStore(deps.pool),
    core: deps.core,
    vault: deps.vault,
    gateway: deps.gateway,
    actions: new AgentActionLog(deps.pool),
    evidence: deps.evidence ?? deps.activity,
    hiring: deps.hiring,
    inProbation,
    slack: deps.slack ? { direct: deps.slack.direct } : null,
    baseUrl: deps.baseUrl,
    now: deps.now,
    timeZone: deps.timeZone,
  })
  return {
    probation,
    performance,
    inProbation,
    lastProbation: async (personId: string) => {
      const period = await probationStore.latestOfPerson(personId)
      return period ? { status: period.status, startDate: period.startDate, closedAt: period.closedAt } : null
    },
    routes: new Hono<AuthEnv>()
      .route('/probation', createProbationApi(probation))
      .route('/performance', createPerformanceApi(performance))
      .route(
        '/comparison',
        createComparisonApi({
          core: deps.core,
          vault: deps.vault,
          hiring: deps.hiring,
          interviews: deps.interviews,
          probation,
          performance,
        }),
      ),
    slackHandler: () => createProbationSlackHandler(probation),
    listen: (events: CoreStore['events']) => probation.listen(events),
    start: () => {
      probation.startTicker()
      performance.startTicker()
    },
  }
}

export type ReviewsModule = ReturnType<typeof createReviewsModule>
