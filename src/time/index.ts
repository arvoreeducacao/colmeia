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
import { type TimeOffDecided, type TimeOffRequested, TimeOffService } from './time-off/service.js'
import { importVacations, type VacationImportReport } from './vacation-import/import.js'
import {
  createPostgresVacationImportStore,
  createVacationImportFingerprint,
} from './vacation-import/postgres.js'
import { createSheetsVacationSource } from './vacation-import/sheets-source.js'
import { createFileVacationSource, type VacationSource } from './vacation-import/source.js'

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
  importVacationsOnce(): Promise<VacationImportReport | undefined>
  startSync(): SyncLoop | undefined
  onTimeOffRequested(listener: (request: TimeOffRequested) => Promise<void>): void
  onTimeOffDecided(listener: (decision: TimeOffDecided) => Promise<void>): void
  timeOff: TimeOffService
}

function vacationSourceOf(config: TimeConfig, fetcher?: typeof fetch): VacationSource | undefined {
  const source = config.vacationImport?.source
  if (!source) return undefined
  if (source.kind === 'file') return createFileVacationSource(source.path)
  return createSheetsVacationSource({ spreadsheetId: source.spreadsheetId, key: source.key, fetch: fetcher })
}

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : 'unknown error')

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
      write: credentials?.write === true,
    })
    log(`time clock import: ${JSON.stringify(report)}`)
    return report
  }
  const vacationImport = deps.config.vacationImport
  const vacationSource = storage ? vacationSourceOf(deps.config, deps.fetch) : undefined
  const importVacationsOnce = async () => {
    if (!storage || !vacationImport || !vacationSource) return undefined
    const report = await importVacations({
      source: vacationSource,
      store: createPostgresVacationImportStore(storage.pool, storage.vault),
      people: deps.people,
      timeline: deps.timeline,
      fingerprint: createVacationImportFingerprint(storage.vault),
      timeZone: deps.config.timeZone,
      write: vacationImport.write,
    })
    log(`vacation import: ${JSON.stringify(report)}`)
    return report
  }
  const routes = createTimeClockRoutes({ repository, people: deps.people, config: deps.config })
  const requestedListeners: ((request: TimeOffRequested) => Promise<void>)[] = []
  const decidedListeners: ((decision: TimeOffDecided) => Promise<void>)[] = []
  const timeOff = new TimeOffService({
    repository:
      deps.timeOffRepository ??
      (storage ? createPostgresTimeOffRepository(storage.pool) : new InMemoryTimeOffRepository()),
    leaves: repository,
    people: deps.people,
    timeline: deps.timeline,
    timeZone: deps.config.timeZone,
    extraDaysOff: deps.config.extraDaysOff,
    onRequested: async (request) => {
      for (const listener of requestedListeners) {
        await listener(request).catch((error: unknown) =>
          log(`time off requested listener failed: ${errorMessage(error)}`),
        )
      }
    },
    onDecided: async (decision) => {
      for (const listener of decidedListeners) {
        await listener(decision).catch((error: unknown) =>
          log(`time off decided listener failed: ${errorMessage(error)}`),
        )
      }
    },
  })
  const imported = Boolean(vacationImport?.write && vacationSource)
  routes.route('/time-off', createTimeOffRoutes(timeOff, { imported }))
  return {
    routes,
    timeOff,
    syncOnce,
    importVacationsOnce,
    onTimeOffRequested(listener) {
      requestedListeners.push(listener)
    },
    onTimeOffDecided(listener) {
      decidedListeners.push(listener)
    },
    startSync: () => {
      const loops: SyncLoop[] = []
      if (source) {
        loops.push(
          startSyncLoop({
            intervalMs: deps.config.syncIntervalMinutes * 60_000,
            run: syncOnce,
            onError: (error) => log(`time clock import failed: ${errorMessage(error)}`),
          }),
        )
      } else log('time clock import disabled: PONTOTEL_USERNAME and PONTOTEL_PASSWORD are not set')
      if (vacationImport && vacationSource) {
        const loop = startSyncLoop({
          intervalMs: vacationImport.intervalMinutes * 60_000,
          run: importVacationsOnce,
          onError: (error) => log(`vacation import failed: ${errorMessage(error)}`),
        })
        void loop.runNow()
        loops.push(loop)
      } else if (vacationImport) log('vacation import disabled: it needs the database')
      else log('vacation import disabled: VACATION_SHEET_ID and VACATION_IMPORT_FILE are not set')
      if (loops.length === 0) return undefined
      return {
        runNow: async () => (await Promise.all(loops.map((loop) => loop.runNow()))).every(Boolean),
        stop: () => {
          for (const loop of loops) loop.stop()
        },
      }
    },
  }
}
