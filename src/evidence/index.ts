import type { AccountsConfig } from '../accounts/config.js'
import { matchAccounts } from '../accounts/match.js'
import type { AccountReadings } from '../accounts/readings.js'
import type { CoreStore } from '../core/store.js'
import type { Pool } from '../db/pool.js'
import type { ReviewEvidenceSource } from '../reviews/performance/service.js'
import { createEvidenceSourcesApi } from './api.js'
import { EvidenceSourcesService, gatherEvidence } from './service.js'
import { EvidenceSourcesStore } from './store.js'
import { createGitHubWorkReader, createPropolisWorkReader, type WorkReader } from './work.js'

export function createEvidenceModule(deps: {
  pool: Pool
  core: CoreStore
  accounts: Pick<AccountsConfig, 'github' | 'internal'>
  readings: Pick<AccountReadings, 'current'>
  slackAvailable: () => boolean
  conversations: ReviewEvidenceSource
  readers?: WorkReader[]
}) {
  const readers: WorkReader[] = deps.readers ?? []
  if (!deps.readers && deps.accounts.github) {
    readers.push(
      createGitHubWorkReader({
        config: deps.accounts.github,
        async loginOf(person) {
          const accounts = deps.readings.current().find((reading) => reading.systemId === 'github')?.accounts
          if (!accounts) return null
          const people = await deps.core.listPeople()
          return matchAccounts(people, accounts).holders.get(person.id)?.[0]?.login ?? null
        },
      }),
    )
  }
  const propolis = deps.accounts.internal.propolis
  if (!deps.readers && propolis) readers.push(createPropolisWorkReader(propolis))
  const service = new EvidenceSourcesService({
    store: new EvidenceSourcesStore(deps.pool),
    core: deps.core,
    slackAvailable: deps.slackAvailable,
    readers,
    log: (message) => console.warn(message),
  })
  return {
    service,
    evidence: gatherEvidence(deps.conversations, service, deps.core),
    routes: createEvidenceSourcesApi(service),
  }
}

export type EvidenceModule = ReturnType<typeof createEvidenceModule>
