import { AgentActionLog } from '../agents/actions.js'
import type { ModelGateway } from '../agents/gateway.js'
import type { CoreStore } from '../core/store.js'
import type { Pool } from '../db/pool.js'
import { FlowStore } from '../flows/store.js'
import { createPublicRecruitingApi, createRecruitingApi } from './api.js'
import { createRecruitingOpeningsSource } from './openings-source.js'
import type { Calendar, CandidateMessenger } from './ports.js'
import { RecruitingService } from './service.js'
import { RecruitingStore } from './store.js'

export type RecruitingModuleDeps = {
  pool: Pool
  core: CoreStore
  gateway: ModelGateway
  messenger: CandidateMessenger
  calendar: Calendar
  now?: () => Date
  screenOnApply?: boolean
}

export function createRecruitingModule(deps: RecruitingModuleDeps) {
  const store = new RecruitingStore(deps.pool)
  const service = new RecruitingService({
    core: deps.core,
    store,
    flows: new FlowStore(deps.pool),
    gateway: deps.gateway,
    actions: new AgentActionLog(deps.pool),
    messenger: deps.messenger,
    calendar: deps.calendar,
    now: deps.now,
  })
  let screening: Promise<number> | null = null
  const screenSoon = () => {
    if (screening) return
    screening = service.screenPending().finally(() => {
      screening = null
    })
  }
  return {
    service,
    store,
    openings: createRecruitingOpeningsSource(store, deps.core),
    routes: createRecruitingApi({ service, store, core: deps.core }),
    publicRoutes: createPublicRecruitingApi({
      service,
      store,
      onApplied: deps.screenOnApply === false ? undefined : screenSoon,
    }),
    startScreening(intervalMs = 60_000) {
      screenSoon()
      const timer = setInterval(screenSoon, intervalMs)
      timer.unref()
      return () => clearInterval(timer)
    },
  }
}

export type RecruitingModule = ReturnType<typeof createRecruitingModule>
