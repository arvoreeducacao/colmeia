import type { Hono } from 'hono'
import type { AccessExecutor } from '../access/ports.js'
import type { AuthEnv } from '../auth/middleware.js'
import { type SyncLoop, startSyncLoop } from '../time/sync-loop.js'
import { createArvoreReader } from './arvore.js'
import { createArvoreExecutor } from './arvore-executor.js'
import { createAwsReader } from './aws.js'
import { createCloudflareReader } from './cloudflare.js'
import type { AccountsConfig } from './config.js'
import { createGitHubReader } from './github.js'
import { createGoogleReader } from './google.js'
import { createHubSpotReader } from './hubspot.js'
import { createInternalUsersReader, internalUserSystems } from './internal-users.js'
import { createMetabaseReader } from './metabase.js'
import { createPhotoRoutes, type PhotoPeople } from './photos.js'
import { createPostHogReader } from './posthog.js'
import { AccountReadings } from './readings.js'
import { createSentryReader } from './sentry.js'
import { createSlackReader } from './slack.js'
import type { AccountReader } from './types.js'

export { loadAccountsConfig } from './config.js'
export type { ReadSystemView, Stray } from './readings.js'
export { AccountReadings } from './readings.js'

export type AccountsModule = {
  readings: AccountReadings
  executors: AccessExecutor[]
  photoRoutes(people: PhotoPeople): Hono<AuthEnv>
  start(): SyncLoop | undefined
}

export function readersOf(config: AccountsConfig, fetcher: typeof fetch = fetch): AccountReader[] {
  const readers: AccountReader[] = []
  if (config.google) readers.push(createGoogleReader(config.google, fetcher))
  if (config.github) readers.push(createGitHubReader(config.github, fetcher))
  if (config.aws) readers.push(createAwsReader(config.aws))
  if (config.slack) readers.push(createSlackReader(config.slack.botToken, fetcher))
  if (config.arvore) readers.push(createArvoreReader(config.arvore, fetcher))
  if (config.metabase) readers.push(createMetabaseReader(config.metabase, fetcher))
  if (config.posthog) readers.push(createPostHogReader(config.posthog, fetcher))
  if (config.sentry) readers.push(createSentryReader(config.sentry, fetcher))
  if (config.hubspot) readers.push(createHubSpotReader(config.hubspot, fetcher))
  if (config.cloudflare) readers.push(createCloudflareReader(config.cloudflare, fetcher))
  for (const system of internalUserSystems) {
    const internal = config.internal[system]
    if (internal) readers.push(createInternalUsersReader(system, internal, fetcher))
  }
  return readers
}

export function executorsOf(config: AccountsConfig, fetcher: typeof fetch = fetch): AccessExecutor[] {
  const executors: AccessExecutor[] = []
  if (config.arvoreExecutor) executors.push(createArvoreExecutor(config.arvoreExecutor, fetcher))
  return executors
}

export function createAccountsModule(deps: {
  config: AccountsConfig
  readers?: AccountReader[]
  executors?: AccessExecutor[]
  log?: (message: string, error?: unknown) => void
}): AccountsModule {
  const log = deps.log ?? ((message: string, error?: unknown) => console.error(message, error))
  const readings = new AccountReadings({ readers: deps.readers ?? readersOf(deps.config), log })
  return {
    readings,
    executors: deps.executors ?? executorsOf(deps.config),
    photoRoutes: (people) => createPhotoRoutes({ people, photos: readings }),
    start() {
      if (readings.configured.length === 0) return undefined
      const loop = startSyncLoop({
        intervalMs: deps.config.intervalMs,
        run: () => readings.refresh(),
        onError: (error) => log('account reading failed', error),
      })
      void loop.runNow()
      return loop
    },
  }
}
