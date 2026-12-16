import { AgentActionLog } from '../agents/actions.js'
import type { ModelGateway } from '../agents/gateway.js'
import type { CoreStore } from '../core/store.js'
import type { Pool } from '../db/pool.js'
import type { FieldVault } from '../security/vault.js'
import { createConversationHooks, createConversationsApi } from './api.js'
import { ConversationsService } from './service.js'
import { ConversationStore } from './store.js'

export const conversationsTokenVariable = 'CONVERSATIONS_INBOUND_TOKEN'

export function loadConversationsToken(env: NodeJS.ProcessEnv = process.env): string | null {
  const token = env[conversationsTokenVariable]?.trim() ?? ''
  if (!token) return null
  if (token.length < 32) throw new Error(`${conversationsTokenVariable} must have at least 32 characters`)
  return token
}

export type ConversationsModuleDeps = {
  pool: Pool
  core: CoreStore
  vault: FieldVault
  gateway: ModelGateway
  inboundToken?: string | null
  now?: () => Date
  timeZone?: string
}

export function createConversationsModule(deps: ConversationsModuleDeps) {
  const store = new ConversationStore(deps.pool)
  const service = new ConversationsService({
    store,
    core: deps.core,
    vault: deps.vault,
    gateway: deps.gateway,
    actions: new AgentActionLog(deps.pool),
    now: deps.now,
    timeZone: deps.timeZone,
  })
  return {
    store,
    service,
    routes: createConversationsApi(service),
    hookRoutes: deps.inboundToken ? createConversationHooks(service, deps.inboundToken) : null,
    seedStarter: () => service.seedStarter(),
  }
}

export type ConversationsModule = ReturnType<typeof createConversationsModule>
