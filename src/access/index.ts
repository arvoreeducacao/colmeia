import type { Hono } from 'hono'
import type { AuthEnv } from '../auth/middleware.js'
import type { Pool } from '../db/pool.js'
import type { AccessSystem, PersonAccess } from './model.js'

export type { PendingAccessItem, PersonAccess, PersonAccessItem } from './model.js'
export type { AccessExecutor } from './ports.js'
export { ExecutorFailure } from './ports.js'

import type { AccessTask } from './model.js'
import type {
  AccessExecutor,
  AccessPeopleSource,
  AccountReadingSource,
  PeopleRegistry,
  PersonChanges,
  TimelineWriter,
} from './ports.js'
import { createPostgresAccessRepository } from './postgres.js'
import { type AccessRepository, InMemoryAccessRepository } from './repository.js'
import { createAccessRoutes } from './routes.js'
import {
  AccessService,
  type AccountCut,
  type FailedRevocations,
  type RevocationHold,
  type RevocationRetry,
  type RevocationRun,
} from './service.js'

export type { AccountCut, FailedRevocations, RevocationHold, RevocationRetry } from './service.js'

export type AccessModuleDeps = {
  people: AccessPeopleSource
  timeline: TimelineWriter
  readings?: AccountReadingSource
  executors?: readonly AccessExecutor[]
  executorsReady?: () => boolean
  readNow?: () => Promise<boolean>
  registry?: PeopleRegistry
  pool?: Pool
  repository?: AccessRepository
  now?: () => Date
  log?: (message: string, error?: unknown) => void
}

export type AccessModule = {
  routes: Hono<AuthEnv>
  service: AccessService
  reconcileAll(): Promise<number>
  personAccess(personId: string): Promise<PersonAccess>
  approveRevocations(personId: string, approvedBy: string): Promise<RevocationRun>
  openTasksFor(personId: string): Promise<AccessTask[]>
  retryLimited(): Promise<RevocationRun>
  failedRevocations(personId: string): Promise<FailedRevocations>
  retryFailedRevocations(personId: string, skip: readonly string[]): Promise<RevocationRetry>
  cutAccount(personId: string, systemId: string, closedBy: string): Promise<AccountCut>
  settleCut(personId: string, systemId: string, closedBy: string): Promise<void>
  holdRevocations(hold: RevocationHold): void
  runArrivalGrants(personId: string): Promise<RevocationRun>
  closeSignedUp(systemIds: readonly string[]): Promise<number>
  registerSystems(systems: readonly AccessSystem[]): Promise<number>
  listen(changes: PersonChanges): void
}

export function createAccessModule(deps: AccessModuleDeps): AccessModule {
  const service = new AccessService({
    repository:
      deps.repository ??
      (deps.pool ? createPostgresAccessRepository(deps.pool) : new InMemoryAccessRepository()),
    people: deps.people,
    timeline: deps.timeline,
    readings: deps.readings,
    executors: deps.executors,
    executorsReady: deps.executorsReady,
    readNow: deps.readNow,
    registry: deps.registry,
    now: deps.now,
  })
  const log = deps.log ?? ((message: string, error?: unknown) => console.error(message, error))
  return {
    routes: createAccessRoutes(service),
    service,
    reconcileAll: () => service.reconcileAll(),
    personAccess: (personId) => service.personAccess(personId),
    approveRevocations: (personId, approvedBy) => service.approveRevocations(personId, approvedBy),
    openTasksFor: (personId) => service.openTasksFor(personId),
    retryLimited: () => service.retryLimited(),
    failedRevocations: (personId) => service.failedRevocations(personId),
    retryFailedRevocations: (personId, skip) => service.retryFailedRevocations(personId, skip),
    cutAccount: (personId, systemId, closedBy) => service.cutAccount(personId, systemId, closedBy),
    settleCut: (personId, systemId, closedBy) => service.settleCut(personId, systemId, closedBy),
    holdRevocations: (hold) => service.holdRevocations(hold),
    runArrivalGrants: (personId) => service.runArrivalGrants(personId),
    closeSignedUp: (systemIds) => service.closeSignedUp(systemIds),
    registerSystems: (systems) => service.registerSystems(systems),
    listen(changes) {
      const onChange = (person: Parameters<AccessService['reconcile']>[0]) => {
        service.reconcile(person).catch((error: unknown) => log('access reconcile failed', error))
      }
      changes.on('person.created', onChange)
      changes.on('person.updated', onChange)
      changes.on('person.offboarded', onChange)
    },
  }
}
