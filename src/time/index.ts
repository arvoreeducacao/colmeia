import { createHash } from 'node:crypto'
import type { Hono } from 'hono'
import { federatedGoogleToken } from '../accounts/google-federation.js'
import type { AuthEnv } from '../auth/middleware.js'
import type { Pool } from '../db/pool.js'
import type { FieldVault } from '../security/vault.js'
import type { TimeConfig } from './config.js'
import { cursorName, type ImportReport, importTimeClock } from './import.js'
import { createPostgresOwnClockRepository } from './own-clock/postgres.js'
import { InMemoryOwnClockRepository, type OwnClockRepository } from './own-clock/repository.js'
import { createOwnClockRoutes } from './own-clock/routes.js'
import { OwnClockService } from './own-clock/service.js'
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
import { createSheetsVacationSource, SHEETS_READ_SCOPE } from './vacation-import/sheets-source.js'
import { createFileVacationSource, type VacationSource } from './vacation-import/source.js'

export { loadTimeConfig } from './config.js'

export type TimeModuleDeps = {
  config: TimeConfig
  people: PeopleDirectory
  timeline: TimelineWriter
  storage?: { pool: Pool; vault: FieldVault }
  repository?: TimeClockRepository
  timeOffRepository?: TimeOffRepository
  ownClockRepository?: OwnClockRepository
  receiptCode?: (value: string) => string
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
  contracts: Pick<TimeOffRepository, 'listContractTypes'>
  clock: OwnClockService
}

function vacationSourceOf(config: TimeConfig, fetcher?: typeof fetch): VacationSource | undefined {
  const source = config.vacationImport?.source
  if (!source) return undefined
  if (source.kind === 'file') return createFileVacationSource(source.path)
  const { spreadsheetId } = source
  if (source.kind === 'sheets')
    return createSheetsVacationSource({ spreadsheetId, key: source.key, fetch: fetcher })
  return createSheetsVacationSource({
    spreadsheetId,
    token: federatedGoogleToken(source.federation, SHEETS_READ_SCOPE, fetcher),
    fetch: fetcher,
  })
}

const receiptField = 'time_clock_receipt'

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
  const connection: { lastReadAt: string | null; error: string | null; people: ReadonlySet<string> | null } =
    {
      lastReadAt: null,
      error: null,
      people: null,
    }
  const syncOnce = async () => {
    if (!source) return undefined
    const startedAt = new Date()
    try {
      const report = await importTimeClock({
        source,
        repository,
        people: deps.people,
        timeline: deps.timeline,
        now: startedAt,
        timeZone: deps.config.timeZone,
        write: credentials?.write === true,
        onActivePeople: (people) => {
          connection.people = people
        },
      })
      connection.lastReadAt = startedAt.toISOString()
      connection.error = null
      log(`time clock import: ${JSON.stringify(report)}`)
      return report
    } catch (error) {
      connection.error = errorMessage(error)
      throw error
    }
  }
  const external = {
    status: async () => ({
      configured: Boolean(source),
      lastReadAt:
        connection.lastReadAt ?? (source ? ((await repository.getCursor(cursorName)) ?? null) : null),
      error: connection.error,
    }),
    activePeople: () => connection.people,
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
  const timeOffRepository =
    deps.timeOffRepository ??
    (storage ? createPostgresTimeOffRepository(storage.pool) : new InMemoryTimeOffRepository())
  const timeOff = new TimeOffService({
    repository: timeOffRepository,
    leaves: repository,
    people: deps.people,
    timeline: deps.timeline,
    timeZone: deps.config.timeZone,
    extraDaysOff: deps.config.extraDaysOff,
    vacationNoticeDays: deps.config.vacationNoticeDays,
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
  const clock = new OwnClockService({
    repository:
      deps.ownClockRepository ??
      (storage
        ? createPostgresOwnClockRepository(storage.pool, storage.vault)
        : new InMemoryOwnClockRepository(repository)),
    punches: repository,
    timeOff: timeOffRepository,
    people: deps.people,
    receiptCode:
      deps.receiptCode ??
      (storage
        ? (value) => storage.vault.index(receiptField, value)
        : (value) => createHash('sha256').update(value).digest('base64url')),
    timeZone: deps.config.timeZone,
    extraDaysOff: deps.config.extraDaysOff,
    source: deps.config.clockSource,
    punchUrl: deps.config.punchUrl ?? null,
    external,
  })
  routes.route('/clock', createOwnClockRoutes(clock))
  return {
    routes,
    timeOff,
    contracts: timeOffRepository,
    clock,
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
        const loop = startSyncLoop({
          intervalMs: deps.config.syncIntervalMinutes * 60_000,
          run: syncOnce,
          onError: (error) => log(`time clock import failed: ${errorMessage(error)}`),
        })
        void loop.runNow()
        loops.push(loop)
      } else log('time clock import disabled: TIME_CLOCK_SOURCE is not pontotel')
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
