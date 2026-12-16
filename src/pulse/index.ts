import { AgentActionLog } from '../agents/actions.js'
import type { ModelGateway } from '../agents/gateway.js'
import type { CoreStore } from '../core/store.js'
import type { Pool } from '../db/pool.js'
import type { FieldVault } from '../security/vault.js'
import { createPulseApi } from './api.js'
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
  return {
    service,
    routes: createPulseApi(service),
    slackHandler: () => createPulseSlackHandler(service),
    start: () => service.startTicker(),
  }
}

export type PulseModule = ReturnType<typeof createPulseModule>
