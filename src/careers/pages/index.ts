import type { Hono } from 'hono'
import type { AuthEnv } from '../../auth/middleware.js'
import { createInMemoryPagesRepository, type PagesRepository } from './repository.js'
import { createPagesRoutes, createPublicPagesRoutes } from './routes.js'
import { type PagesPeople, PagesService } from './service.js'

export type PagesModuleDeps = {
  people: PagesPeople
  repository?: PagesRepository
  now?: () => Date
}

export type PagesModule = {
  service: PagesService
  routes: Hono<AuthEnv>
  publicRoutes: Hono
}

export function createPagesModule(deps: PagesModuleDeps): PagesModule {
  const service = new PagesService(deps.repository ?? createInMemoryPagesRepository(), deps.people, deps.now)
  return { service, routes: createPagesRoutes(service), publicRoutes: createPublicPagesRoutes(service) }
}
