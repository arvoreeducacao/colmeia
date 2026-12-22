import { S3Client } from '@aws-sdk/client-s3'
import type { Hono } from 'hono'
import type { AgentActionLog } from '../agents/actions.js'
import type { ModelGateway } from '../agents/gateway.js'
import type { AuthEnv } from '../auth/middleware.js'
import type { Pool } from '../db/pool.js'
import type { FieldVault } from '../security/vault.js'
import type { LearningConfig } from './config.js'
import { orgFrom, securityTrackId } from './curriculum/index.js'
import { createS3LessonFiles } from './files.js'
import { defaultPhishingConfig, type PhishingConfig } from './phishing/config.js'
import { createPostgresPhishingRepository } from './phishing/postgres.js'
import { InMemoryPhishingRepository, type PhishingRepository } from './phishing/repository.js'
import { createPhishingPublicRoutes, createTrackEmailRoutes } from './phishing/routes.js'
import { cloudflareProvider, logProvider, type SendProvider } from './phishing/send-provider.js'
import { PhishingService } from './phishing/service.js'
import type { LearningPeopleSource, LessonFiles, TimelineWriter } from './ports.js'
import { createPostgresLearningRepository } from './postgres.js'
import { InMemoryLearningRepository, type LearningRepository } from './repository.js'
import { createLearningRoutes } from './routes.js'
import { LearningService } from './service.js'
import { starterTracks } from './starter-tracks.js'
import { SurveyService } from './survey/service.js'
import { createPostgresSurveyStore, InMemorySurveyStore, type SurveyStore } from './survey/store.js'

export type LearningModuleDeps = {
  people: LearningPeopleSource
  timeline: TimelineWriter
  pool?: Pool
  config?: Partial<LearningConfig>
  repository?: LearningRepository
  phishing?: Partial<PhishingConfig>
  phishingRepository?: PhishingRepository
  sendProvider?: SendProvider
  files?: LessonFiles
  vault?: FieldVault
  surveyStore?: SurveyStore
  gateway?: ModelGateway
  actions?: AgentActionLog
  notify?: (personId: string, text: string) => Promise<boolean>
  baseUrl?: string
  now?: () => Date
}

export type LearningModule = {
  routes: Hono<AuthEnv>
  publicRoutes: Hono
  service: LearningService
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
  const repository =
    deps.repository ??
    (deps.pool
      ? createPostgresLearningRepository(deps.pool, starterTracks(org))
      : new InMemoryLearningRepository(starterTracks(org)))
  const phishingConfig: PhishingConfig = { ...defaultPhishingConfig, ...config.phishing, ...deps.phishing }
  const phishing = new PhishingService({
    repository:
      deps.phishingRepository ??
      (deps.pool ? createPostgresPhishingRepository(deps.pool) : new InMemoryPhishingRepository()),
    tracks: repository,
    people: deps.people,
    provider: deps.sendProvider ?? providerFor(phishingConfig),
    config: phishingConfig,
    orgDomain: org.domain,
    orgName: org.name,
    securityTrackId,
    now: deps.now,
  })
  const files =
    deps.files ??
    (config.filesBucket && config.region
      ? createS3LessonFiles(config.filesBucket, new S3Client({ region: config.region }))
      : undefined)
  const surveyStore =
    deps.surveyStore ??
    (deps.pool && deps.vault ? createPostgresSurveyStore(deps.pool, deps.vault) : new InMemorySurveyStore())
  const service = new LearningService({
    repository,
    people: deps.people,
    timeline: deps.timeline,
    timeZone: config.timeZone ?? 'America/Sao_Paulo',
    contacts: { report: org.reportEmail || null, privacy: org.privacyEmail || null },
    organization: org.name,
    securityTrackId,
    files,
    surveys: surveyStore,
    emails: {
      summary: (trackId) => phishing.summary(trackId),
      locked: (trackId) => phishing.locked(trackId),
    },
    now: deps.now,
  })
  const surveys = new SurveyService({
    learning: service,
    store: surveyStore,
    gateway: deps.gateway,
    actions: deps.actions,
    notify: deps.notify,
    baseUrl: deps.baseUrl ?? '',
    timeZone: config.timeZone ?? 'America/Sao_Paulo',
    now: deps.now,
  })
  const routes = createLearningRoutes(service, surveys)
  routes.route('/', createTrackEmailRoutes(phishing))
  let dispatching = false
  const startDispatch = () => {
    void phishing
      .convertCampaigns()
      .catch((error: unknown) => console.error('phishing campaign conversion failed', error))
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
    phishing,
    startDispatch,
  }
}
