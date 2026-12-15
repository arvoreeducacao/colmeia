import type { Hono } from 'hono'
import type { AuthEnv } from '../auth/middleware.js'
import type { Pool } from '../db/pool.js'
import type { FieldVault } from '../security/vault.js'
import type { TimeConfig } from './config.js'
import { type ImportReport, importTimeClock } from './import.js'
import { PontoTelClient } from './pontotel/client.js'
import type { PeopleDirectory, TimelineWriter } from './ports.js'
import { createPostgresTimeClockRepository } from './postgres.js'
import { InMemoryTimeClockRepository, type TimeClockRepository } from './repository.js'
import { createTimeClockRoutes } from './routes.js'
import { type SyncLoop, startSyncLoop } from './sync-loop.js'
import { createPostgresTimeOffRepository } from './time-off/postgres.js'
import { InMemoryTimeOffRepository, type TimeOffRepository } from './time-off/repository.js'
import { createTimeOffRoutes } from './time-off/routes.js'
import { TimeOffService } from './time-off/service.js'

export { loadTimeConfig } from './config.js'

export type TimeModuleDeps = {
  config: TimeConfig
  people: PeopleDirectory
  timeline: TimelineWriter
  storage?: { pool: Pool; vault: FieldVault }
  repository?: TimeClockRepository
  timeOffRepository?: TimeOffRepository
  fetch?: typeof fetch
  log?: (message: string) => void
}

export type TimeModule = {
  routes: Hono<AuthEnv>
  syncOnce(): Promise<ImportReport | undefined>
  startSync(): SyncLoop | undefined
}

export function createTimeModule(deps: TimeModuleDeps): TimeModule {
  const { storage } = deps
  const repository =
    deps.repository ??
    (storage
      ? createPostgresTimeClockRepository(storage.pool, storage.vault)
      : new InMemoryTimeClockRepository())
  const log = deps.log ?? ((message: string) => console.log(message))
  const credentials = deps.config.pontotel
  const source = credentials ? new PontoTelClient({ ...credentials, fetch: deps.fetch }) : undefined
  const syncOnce = async () => {
    if (!source) return undefined
    const report = await importTimeClock({
      source,
      repository,
      people: deps.people,
      timeline: deps.timeline,
      now: new Date(),
      timeZone: deps.config.timeZone,
    })
    log(`time clock import: ${JSON.stringify(report)}`)
    return report
  }
  const routes = createTimeClockRoutes({ repository, people: deps.people, config: deps.config })
  const timeOff = new TimeOffService({
    repository:
      deps.timeOffRepository ??
      (storage ? createPostgresTimeOffRepository(storage.pool) : new InMemoryTimeOffRepository()),
    leaves: repository,
    people: deps.people,
    timeline: deps.timeline,
    timeZone: deps.config.timeZone,
    extraDaysOff: deps.config.extraDaysOff,
  })
  routes.route('/time-off', createTimeOffRoutes(timeOff))
  return {
    routes,
    syncOnce,
    startSync: () => {
      if (!source) {
        log('time clock import disabled: PONTOTEL_USERNAME and PONTOTEL_PASSWORD are not set')
        return undefined
      }
      return startSyncLoop({
        intervalMs: deps.config.syncIntervalMinutes * 60_000,
        run: syncOnce,
        onError: (error) =>
          log(`time clock import failed: ${error instanceof Error ? error.message : 'unknown error'}`),
      })
    },
  }
}
