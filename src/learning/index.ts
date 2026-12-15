import type { Hono } from 'hono'
import type { AuthEnv } from '../auth/middleware.js'
import type { LearningPeopleSource, TimelineWriter } from './ports.js'
import { InMemoryLearningRepository, type LearningRepository } from './repository.js'
import { createLearningRoutes } from './routes.js'
import { LearningService } from './service.js'
import { starterTracks } from './starter-tracks.js'

export type LearningModuleDeps = {
  people: LearningPeopleSource
  timeline: TimelineWriter
  repository?: LearningRepository
  timeZone?: string
  now?: () => Date
}

export type LearningModule = {
  routes: Hono<AuthEnv>
  service: LearningService
}

export function createLearningModule(deps: LearningModuleDeps): LearningModule {
  const service = new LearningService({
    repository: deps.repository ?? new InMemoryLearningRepository(starterTracks),
    people: deps.people,
    timeline: deps.timeline,
    timeZone: deps.timeZone ?? 'America/Sao_Paulo',
    now: deps.now,
  })
  return { routes: createLearningRoutes(service), service }
}
