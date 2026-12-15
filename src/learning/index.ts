import type { Hono } from 'hono'
import type { ModelGateway } from '../agents/gateway.js'
import type { AuthEnv } from '../auth/middleware.js'
import { SecurityAgent } from './agent/agent.js'
import { createSecurityAgentRoutes } from './agent/routes.js'
import type { LearningConfig } from './config.js'
import { orgFrom } from './curriculum/index.js'
import type { LearningPeopleSource, TimelineWriter } from './ports.js'
import { InMemoryLearningRepository, type LearningRepository } from './repository.js'
import { createLearningRoutes } from './routes.js'
import { LearningService } from './service.js'
import { starterTracks } from './starter-tracks.js'

export type LearningModuleDeps = {
  people: LearningPeopleSource
  timeline: TimelineWriter
  config?: Partial<LearningConfig>
  repository?: LearningRepository
  gateway?: ModelGateway
  securityTechEmails?: readonly string[]
  now?: () => Date
}

export type LearningModule = {
  routes: Hono<AuthEnv>
  service: LearningService
  agent: SecurityAgent
}

export function createLearningModule(deps: LearningModuleDeps): LearningModule {
  const config = deps.config ?? {}
  const org = orgFrom({
    name: config.orgName,
    domain: config.orgDomain,
    reportEmail: config.reportEmail,
    privacyEmail: config.privacyEmail,
  })
  const service = new LearningService({
    repository: deps.repository ?? new InMemoryLearningRepository(starterTracks(org)),
    people: deps.people,
    timeline: deps.timeline,
    timeZone: config.timeZone ?? 'America/Sao_Paulo',
    contacts: { report: org.reportEmail || null, privacy: org.privacyEmail || null },
    organization: org.name,
    now: deps.now,
  })
  const agent = new SecurityAgent({
    people: deps.people,
    gateway: deps.gateway,
    orgDomain: org.domain,
    reportEmail: org.reportEmail || null,
    techEmails: deps.securityTechEmails ?? [],
    now: deps.now,
  })
  const routes = createLearningRoutes(service)
  routes.route('/agent', createSecurityAgentRoutes(agent))
  return { routes, service, agent }
}
