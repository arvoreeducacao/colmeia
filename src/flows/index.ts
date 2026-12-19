import { AgentActionLog } from '../agents/actions.js'
import type { ModelGateway } from '../agents/gateway.js'
import type { CoreStore } from '../core/store.js'
import type { Pool } from '../db/pool.js'
import { createFlowsApi } from './api.js'
import type { RequestBoard } from './board.js'
import { FlowEngine } from './engine.js'
import { FlowRequestStore } from './request-store.js'
import { FlowStore } from './store.js'
import { FlowTemplateStore } from './template-store.js'

export type FlowsModuleDeps = {
  pool: Pool
  core: CoreStore
  gateway: ModelGateway
  board?: RequestBoard
  daysOff?: () => Promise<string[]>
  now?: () => Date
  timeZone?: string
}

export function createFlowsModule(deps: FlowsModuleDeps) {
  const templates = new FlowTemplateStore(deps.pool)
  const engine = new FlowEngine({
    templates,
    requests: new FlowRequestStore(deps.pool),
    flows: new FlowStore(deps.pool),
    core: deps.core,
    gateway: deps.gateway,
    actions: new AgentActionLog(deps.pool),
    board: deps.board,
    daysOff: deps.daysOff,
    now: deps.now,
    timeZone: deps.timeZone,
  })
  return {
    engine,
    templates,
    routes: createFlowsApi({ engine, templates }),
  }
}

export type FlowsModule = ReturnType<typeof createFlowsModule>
