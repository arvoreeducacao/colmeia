import type { Hono } from 'hono'
import type { ModelGateway } from '../agents/gateway.js'
import type { AuthEnv } from '../auth/middleware.js'
import { SecurityAgent } from './agent/agent.js'
import { createSecurityAgentRoutes } from './agent/routes.js'
import type { LearningConfig } from './config.js'
import { orgFrom, securityTrackId } from './curriculum/index.js'
import { defaultPhishingConfig, type PhishingConfig } from './phishing/config.js'
import { InMemoryPhishingRepository, type PhishingRepository } from './phishing/repository.js'
import { createPhishingPublicRoutes, createPhishingRoutes } from './phishing/routes.js'
import { cloudflareProvider, logProvider, type SendProvider } from './phishing/send-provider.js'
import { PhishingService } from './phishing/service.js'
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
  phishing?: Partial<PhishingConfig>
  phishingRepository?: PhishingRepository
  sendProvider?: SendProvider
  now?: () => Date
}

export type LearningModule = {
  routes: Hono<AuthEnv>
  publicRoutes: Hono
  service: LearningService
  agent: SecurityAgent
  phishing: PhishingService
  startDispatch(): () => void
}

function providerFor(config: PhishingConfig): SendProvider {
  if (config.provider === 'cloudflare' && config.cloudflareAccountId && config.cloudflareToken) {
    return cloudflareProvider({ accountId: config.cloudflareAccountId, token: config.cloudflareToken })
  }
  return logProvider()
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
  const phishingConfig: PhishingConfig = { ...defaultPhishingConfig, ...config.phishing, ...deps.phishing }
  const phishing = new PhishingService({
    repository: deps.phishingRepository ?? new InMemoryPhishingRepository(),
    people: deps.people,
    provider: deps.sendProvider ?? providerFor(phishingConfig),
    config: phishingConfig,
    orgDomain: org.domain,
    securityTrackId,
    now: deps.now,
  })
  const routes = createLearningRoutes(service)
  routes.route('/agent', createSecurityAgentRoutes(agent))
  routes.route('/phishing', createPhishingRoutes(phishing))
  let dispatching = false
  const startDispatch = () => {
    const timer = setInterval(() => {
      if (dispatching) return
      dispatching = true
      void phishing
        .dispatchDue()
        .catch((error: unknown) => console.error('phishing dispatch failed', error))
        .finally(() => {
          dispatching = false
        })
    }, phishingConfig.dispatchMinutes * 60_000)
    timer.unref()
    return () => clearInterval(timer)
  }
  return {
    routes,
    publicRoutes: createPhishingPublicRoutes(phishing),
    service,
    agent,
    phishing,
    startDispatch,
  }
}
