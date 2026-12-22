import { S3Client } from '@aws-sdk/client-s3'
import type { Hono } from 'hono'
import type { AgentActionLog } from '../agents/actions.js'
import type { ModelGateway } from '../agents/gateway.js'
import type { AuthEnv } from '../auth/middleware.js'
import type { Pool } from '../db/pool.js'
import type { FieldVault } from '../security/vault.js'
import { SecurityAssistant } from './assistant/service.js'
import { createPostgresQuestionStore, InMemoryQuestionStore, type QuestionStore } from './assistant/store.js'
import type { LearningConfig } from './config.js'
import { orgFrom, securityTrackId } from './curriculum/index.js'
import { defaultTrackEmailConfig, type TrackEmailConfig } from './emails/config.js'
import { createPostgresTrackEmailRepository } from './emails/postgres.js'
import { InMemoryTrackEmailRepository, type TrackEmailRepository } from './emails/repository.js'
import { createBaitPublicRoutes, createTrackEmailRoutes } from './emails/routes.js'
import { cloudflareProvider, logProvider, type SendProvider } from './emails/send-provider.js'
import { TrackEmailService } from './emails/service.js'
import { createS3LessonFiles } from './files.js'
import type { LearningPeopleSource, LessonFiles, TimelineWriter } from './ports.js'
import { createPostgresLearningRepository } from './postgres.js'
import { InMemoryLearningRepository, type LearningRepository } from './repository.js'
import { createLearningRoutes } from './routes.js'
import { LearningService } from './service.js'
import { starterTracks } from './starter-tracks.js'
import { SurveyService } from './survey/service.js'
import { createPostgresSurveyStore, InMemorySurveyStore, type SurveyStore } from './survey/store.js'
import { createS3VideoStore, type VideoStore } from './videos.js'
import { VisitService } from './visits/service.js'
import { createPostgresVisitStore, InMemoryVisitStore, type VisitStore } from './visits/store.js'

const reminderMinutes = 30

export type LearningModuleDeps = {
  people: LearningPeopleSource
  timeline: TimelineWriter
  pool?: Pool
  config?: Partial<LearningConfig>
  repository?: LearningRepository
  trackEmails?: Partial<TrackEmailConfig>
  emailRepository?: TrackEmailRepository
  sendProvider?: SendProvider
  files?: LessonFiles
  videos?: VideoStore
  vault?: FieldVault
  surveyStore?: SurveyStore
  visitStore?: VisitStore
  gateway?: ModelGateway
  questionStore?: QuestionStore
  actions?: AgentActionLog
  notify?: (personId: string, text: string) => Promise<boolean>
  baseUrl?: string
  now?: () => Date
}

export type LearningModule = {
  routes: Hono<AuthEnv>
  publicRoutes: Hono
  service: LearningService
  trackEmails: TrackEmailService
  startDispatch(): () => void
  startReminders(): () => void
}

function providerFor(config: TrackEmailConfig): SendProvider {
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
  const emailConfig: TrackEmailConfig = {
    ...defaultTrackEmailConfig,
    ...config.trackEmails,
    ...deps.trackEmails,
  }
  const trackEmails = new TrackEmailService({
    repository:
      deps.emailRepository ??
      (deps.pool ? createPostgresTrackEmailRepository(deps.pool) : new InMemoryTrackEmailRepository()),
    tracks: repository,
    people: deps.people,
    provider: deps.sendProvider ?? providerFor(emailConfig),
    config: emailConfig,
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
  const videos =
    deps.videos ??
    (config.filesBucket && config.filesKey && config.region
      ? createS3VideoStore(config.filesBucket, config.filesKey, new S3Client({ region: config.region }))
      : undefined)
  const surveyStore =
    deps.surveyStore ??
    (deps.pool && deps.vault ? createPostgresSurveyStore(deps.pool, deps.vault) : new InMemorySurveyStore())
  const visitStore =
    deps.visitStore ?? (deps.pool ? createPostgresVisitStore(deps.pool) : new InMemoryVisitStore())
  const service = new LearningService({
    repository,
    people: deps.people,
    timeline: deps.timeline,
    timeZone: config.timeZone ?? 'America/Sao_Paulo',
    contacts: { report: org.reportEmail || null, privacy: org.privacyEmail || null },
    organization: org.name,
    securityTrackId,
    files,
    videos,
    surveys: surveyStore,
    visits: visitStore,
    emails: {
      summary: (trackId) => trackEmails.summary(trackId),
      locked: (trackId) => trackEmails.locked(trackId),
      ownBaits: (personId) => trackEmails.ownBaits(personId),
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
  const visits = new VisitService({
    learning: service,
    store: visitStore,
    reminders: surveyStore,
    notify: deps.notify,
    baseUrl: deps.baseUrl ?? '',
    timeZone: config.timeZone ?? 'America/Sao_Paulo',
    now: deps.now,
  })
  const assistant = new SecurityAssistant({
    store:
      deps.questionStore ??
      (deps.pool && deps.vault
        ? createPostgresQuestionStore(deps.pool, deps.vault)
        : new InMemoryQuestionStore()),
    orgDomain: org.domain,
    reportEmail: org.reportEmail || null,
    reportBait: (personId, token) => trackEmails.reportOwn(personId, token),
    askerOf: async (personId) => (await deps.people.listPeople()).find((person) => person.id === personId),
    gateway: deps.gateway,
    actions: deps.actions,
    now: deps.now,
  })
  const routes = createLearningRoutes(service, surveys, visits, videos, assistant)
  routes.route('/', createTrackEmailRoutes(trackEmails))
  let dispatching = false
  const startDispatch = () => {
    void trackEmails
      .convertCampaigns()
      .catch((error: unknown) => console.error('track e-mail conversion failed', error))
    const timer = setInterval(() => {
      if (dispatching) return
      dispatching = true
      void trackEmails
        .dispatchDue()
        .catch((error: unknown) => console.error('track e-mail dispatch failed', error))
        .finally(() => {
          dispatching = false
        })
    }, emailConfig.dispatchMinutes * 60_000)
    timer.unref()
    return () => clearInterval(timer)
  }
  const startReminders = () => {
    let reminding = false
    const timer = setInterval(() => {
      if (reminding) return
      reminding = true
      void visits
        .remindIdle()
        .catch((error: unknown) => console.error('learning reminders failed', error))
        .finally(() => {
          reminding = false
        })
    }, reminderMinutes * 60_000)
    timer.unref()
    return () => clearInterval(timer)
  }
  return {
    routes,
    publicRoutes: createBaitPublicRoutes(trackEmails),
    service,
    trackEmails,
    startDispatch,
    startReminders,
  }
}
