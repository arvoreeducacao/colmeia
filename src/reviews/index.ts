import { Hono } from 'hono'
import { AgentActionLog } from '../agents/actions.js'
import type { ModelGateway } from '../agents/gateway.js'
import type { AuthEnv } from '../auth/middleware.js'
import type { CoreStore } from '../core/store.js'
import type { Pool } from '../db/pool.js'
import type { FieldVault } from '../security/vault.js'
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
  activity: ActivitySource
  slack?: ProbationSlack | null
  baseUrl: string
  now?: () => Date
  timeZone?: string
}

export function createReviewsModule(deps: ReviewsModuleDeps) {
  const probation = new ProbationService({
    store: new ProbationStore(deps.pool),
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
  return {
    probation,
    routes: new Hono<AuthEnv>().route('/probation', createProbationApi(probation)),
    slackHandler: () => createProbationSlackHandler(probation),
    listen: (events: CoreStore['events']) => probation.listen(events),
    start: () => probation.startTicker(),
  }
}

export type ReviewsModule = ReturnType<typeof createReviewsModule>
