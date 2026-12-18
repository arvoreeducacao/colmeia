import type { Hono } from 'hono'
import type { AuthEnv } from '../auth/middleware.js'
import { type SyncLoop, startSyncLoop } from '../time/sync-loop.js'
import { createAwsReader } from './aws.js'
import type { AccountsConfig } from './config.js'
import { createGitHubReader } from './github.js'
import { createGoogleReader } from './google.js'
import { createPhotoRoutes, type PhotoPeople } from './photos.js'
import { AccountReadings } from './readings.js'
import { createSlackReader } from './slack.js'
import type { AccountReader } from './types.js'

export { loadAccountsConfig } from './config.js'
export type { ReadSystemView, Stray } from './readings.js'
export { AccountReadings } from './readings.js'

export type AccountsModule = {
  readings: AccountReadings
  photoRoutes(people: PhotoPeople): Hono<AuthEnv>
  start(): SyncLoop | undefined
}

export function readersOf(config: AccountsConfig, fetcher: typeof fetch = fetch): AccountReader[] {
  const readers: AccountReader[] = []
  if (config.google) readers.push(createGoogleReader(config.google, fetcher))
  if (config.github) readers.push(createGitHubReader(config.github, fetcher))
  if (config.aws) readers.push(createAwsReader(config.aws))
  if (config.slack) readers.push(createSlackReader(config.slack.botToken, fetcher))
  return readers
}

export function createAccountsModule(deps: {
  config: AccountsConfig
  readers?: AccountReader[]
  log?: (message: string, error?: unknown) => void
}): AccountsModule {
  const log = deps.log ?? ((message: string, error?: unknown) => console.error(message, error))
  const readings = new AccountReadings({ readers: deps.readers ?? readersOf(deps.config), log })
  return {
    readings,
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
