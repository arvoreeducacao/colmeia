import { Hono } from 'hono'
import { AgentActionLog } from '../agents/actions.js'
import type { ModelGateway } from '../agents/gateway.js'
import type { AuthEnv } from '../auth/middleware.js'
import type { CoreStore } from '../core/store.js'
import type { Pool } from '../db/pool.js'
import type { GoalEvidence } from '../goals/model.js'
import type { FieldVault } from '../security/vault.js'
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
  activity: ActivitySource & ReviewEvidenceSource
  goals?: GoalEvidenceSource | null
  slack?: ProbationSlack | null
  baseUrl: string
  now?: () => Date
  timeZone?: string
}

export type GoalEvidenceSource = {
  goalEvidenceOf(personId: string, from: string, to: string): Promise<GoalEvidence[]>
}

export function withGoalEvidence(
  source: ReviewEvidenceSource,
  goals: GoalEvidenceSource | null,
): ReviewEvidenceSource {
  if (!goals) return source
  return {
    async reviewEvidenceOf(reader, personId, from, to) {
      const [evidence, goalEvidence] = await Promise.all([
        source.reviewEvidenceOf(reader, personId, from, to),
        goals.goalEvidenceOf(personId, from, to).catch((error: unknown) => {
          console.error('goal evidence failed', error instanceof Error ? error.message : error)
          return []
        }),
      ])
      return { ...evidence, goals: goalEvidence }
    },
    participantsOf: (conversationIds) => source.participantsOf(conversationIds),
  }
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
    evidence: withGoalEvidence(deps.activity, deps.goals ?? null),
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
    routes: new Hono<AuthEnv>()
      .route('/probation', createProbationApi(probation))
      .route('/performance', createPerformanceApi(performance)),
    slackHandler: () => createProbationSlackHandler(probation),
    listen: (events: CoreStore['events']) => probation.listen(events),
    start: () => {
      probation.startTicker()
      performance.startTicker()
    },
  }
}

export type ReviewsModule = ReturnType<typeof createReviewsModule>
