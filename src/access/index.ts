import type { Hono } from 'hono'
import type { AuthEnv } from '../auth/middleware.js'
import type { Pool } from '../db/pool.js'
import type { PersonAccess } from './model.js'

export type { PersonAccess, PersonAccessItem } from './model.js'

import type { AccessPeopleSource, AccountReadingSource, PersonChanges, TimelineWriter } from './ports.js'
import { createPostgresAccessRepository } from './postgres.js'
import { type AccessRepository, InMemoryAccessRepository } from './repository.js'
import { createAccessRoutes } from './routes.js'
import { AccessService } from './service.js'

export type AccessModuleDeps = {
  people: AccessPeopleSource
  timeline: TimelineWriter
  readings?: AccountReadingSource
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
    now: deps.now,
  })
  const log = deps.log ?? ((message: string, error?: unknown) => console.error(message, error))
  return {
    routes: createAccessRoutes(service),
    service,
    reconcileAll: () => service.reconcileAll(),
    personAccess: (personId) => service.personAccess(personId),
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
