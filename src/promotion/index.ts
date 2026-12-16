import type { AgentActionLog } from '../agents/actions.js'
import type { ModelGateway } from '../agents/gateway.js'
import type { CoreStore } from '../core/store.js'
import type { FlowEngine } from '../flows/engine.js'
import type { SlackDirect } from '../slack/web-api.js'
import { createPromotionApi } from './api.js'
import { PromotionService } from './service.js'

export type PromotionModuleDeps = {
  engine: FlowEngine
  core: CoreStore
  gateway: ModelGateway
  actions: AgentActionLog
  direct?: SlackDirect
}

export function createPromotionModule(deps: PromotionModuleDeps) {
  const service = new PromotionService(deps)
  deps.engine.registerAgent(service.agent())
  return { service, routes: createPromotionApi(service) }
}

export type PromotionModule = ReturnType<typeof createPromotionModule>
