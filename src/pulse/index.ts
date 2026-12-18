import { AgentActionLog } from '../agents/actions.js'
import type { ModelGateway } from '../agents/gateway.js'
import type { CoreStore } from '../core/store.js'
import type { Pool } from '../db/pool.js'
import type { Launches } from '../launches/store.js'
import type { FieldVault } from '../security/vault.js'
import { createPulseApi } from './api.js'
import { CheckinStore, WeeklyCheckin } from './checkin.js'
import { PulseService, type PulseSlack } from './service.js'
import { createPulseSlackHandler } from './slack.js'
import { PulseStore } from './store.js'

export type PulseModuleDeps = {
  pool: Pool
  core: CoreStore
  vault: FieldVault
  gateway: ModelGateway
  slack?: PulseSlack | null
  baseUrl: string
  launches?: Launches
  roles?: { holders(role: 'people_team'): Promise<string[]> }
  now?: () => Date
  timeZone?: string
}

export function createPulseModule(deps: PulseModuleDeps) {
  const service = new PulseService({
    store: new PulseStore(deps.pool),
    core: deps.core,
    vault: deps.vault,
    gateway: deps.gateway,
    actions: new AgentActionLog(deps.pool),
    slack: deps.slack,
    baseUrl: deps.baseUrl,
    now: deps.now,
    timeZone: deps.timeZone,
  })
  const checkin =
    deps.launches && deps.roles
      ? new WeeklyCheckin({
          pulse: service,
          store: new CheckinStore(deps.pool),
          launches: deps.launches,
          roles: deps.roles,
          core: deps.core,
          direct: deps.slack?.direct ?? null,
          baseUrl: deps.baseUrl,
        })
      : null
  return {
    service,
    checkin,
    routes: createPulseApi(service),
    slackHandler: () => createPulseSlackHandler(service),
    start: () => {
      service.startTicker()
      checkin?.start()
    },
  }
}

export type PulseModule = ReturnType<typeof createPulseModule>
