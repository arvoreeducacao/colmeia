import type { CoreStore } from '../core/store.js'
import type { Pool } from '../db/pool.js'
import { ReadAudit } from '../security/audit.js'
import type { FieldVault } from '../security/vault.js'
import { createListeningApi } from './api.js'
import { createListeningPage } from './page.js'
import { type ListeningDeps, ListeningService, type ListeningSlack, type RecipientRoles } from './service.js'
import { createListeningSlackHandler } from './slack.js'
import { ListeningStore } from './store.js'

export type ListeningModuleDeps = {
  pool: Pool
  core: CoreStore
  vault: FieldVault
  roles: RecipientRoles
  passkeys?: ListeningDeps['passkeys']
  slack?: ListeningSlack | null
  baseUrl: string
  now?: () => Date
  timeZone?: string
}

export function createListeningModule(deps: ListeningModuleDeps) {
  const service = new ListeningService({
    store: new ListeningStore(deps.pool),
    core: deps.core,
    vault: deps.vault,
    audit: new ReadAudit(deps.pool),
    roles: deps.roles,
    passkeys: deps.passkeys,
    slack: deps.slack,
    baseUrl: deps.baseUrl,
    now: deps.now,
    timeZone: deps.timeZone,
  })
  return {
    service,
    routes: createListeningApi(service),
    publicRoutes: createListeningPage(service),
    slackHandler: () => createListeningSlackHandler(service),
    start: () => service.startCleaner(),
  }
}

export type ListeningModule = ReturnType<typeof createListeningModule>
