import { ECSClient } from '@aws-sdk/client-ecs'
import { S3Client } from '@aws-sdk/client-s3'
import { serve } from '@hono/node-server'
import { createAccessModule } from './access/index.js'
import { writeOwnPackages, writePackageItems } from './access/postgres.js'
import { createAccountsModule, loadAccountsConfig, SIGN_UP_SYSTEMS } from './accounts/index.js'
import { createAdmissionModule, slackSignupUrlOf } from './admission/index.js'
import { createSignatree, loadSignatreeConfig } from './admission/signatree.js'
import { AgentActionLog } from './agents/actions.js'
import { createModelGateway, createUnconfiguredGateway, loadGatewayConfig } from './agents/gateway.js'
import { createAgentWorkApi } from './agents/work.js'
import { googleEnabled } from './auth/google.js'
import { sessionTokenOf } from './auth/middleware.js'
import { SENSITIVE_SESSION_TTL_MS, SessionStore } from './auth/sessions.js'
import { createPublicCareers } from './careers/index.js'
import { createPagesModule } from './careers/pages/index.js'
import { createPostgresPagesRepository } from './careers/pages/postgres.js'
import { loadConfig } from './config.js'
import { agendaLines } from './conversations/agenda.js'
import { createMeetingCalendar } from './conversations/calendar.js'
import { noticeAudienceOf } from './conversations/feedbacks.js'
import { createConversationsModule, loadConversationsToken } from './conversations/index.js'
import { PositionCatalog } from './core/catalog.js'
import { PositionMerges } from './core/position-merges.js'
import { CoreStore } from './core/store.js'
import { BACKGROUND_LOOPS_LOCK, connectLockSession, runAsLeader } from './db/leader.js'
import { migrate } from './db/migrate.js'
import { createPool } from './db/pool.js'
import { createDevelopmentModule } from './development/index.js'
import { DirectoryPusher, directoryPushConfigOf } from './directory/push.js'
import { createEmployerBrandModule } from './employer-brand/index.js'
import { createEvidenceModule } from './evidence/index.js'
import { createFeedbackModule } from './feedback/index.js'
import { createMcpRequestBoard, loadRequestBoardConfig } from './flows/board.js'
import { createHandoffActions, handoffSpecs, pendingReadyNote } from './flows/handoff.js'
import { createFlowsModule } from './flows/index.js'
import { FlowRequestStore } from './flows/request-store.js'
import { FlowSlack } from './flows/slack.js'
import { createGupyModule } from './gupy/index.js'
import { createInsightsModule } from './insights/index.js'
import { createJourneyModule } from './journey/index.js'
import { createLaunchesModule } from './launches/index.js'
import { loadLearningConfig } from './learning/config.js'
import { createLearningModule } from './learning/index.js'
import { writeTrackPositions } from './learning/postgres.js'
import { createListeningModule } from './listening/index.js'
import { ListeningStore } from './listening/store.js'
import { createPostgresOAuthStore } from './mcp/index.js'
import { createMemoryModule } from './memory/index.js'
import { createOffboardingModule } from './offboarding/index.js'
import { offboardingSlack } from './offboarding/slack.js'
import { createSlackTechBot, loadTechBotConfig } from './offboarding/tech-bot.js'
import { createGoogleRoomCalendar } from './org/google-room-calendar.js'
import { createOrgModule } from './org/module.js'
import { createPastReviewsModule } from './past-reviews/index.js'
import { createPeopleImportRoutes, localDay } from './people-import/routes.js'
import { createPeopleRequestsApi, peopleRequestsReaderOf } from './people-requests/index.js'
import { phoneNotifierOf } from './phone/notices.js'
import { createPoliciesModule } from './policies/index.js'
import { createPositionsModule } from './positions/index.js'
import { createPromotionModule } from './promotion/index.js'
import { promotionSlack } from './promotion/slack.js'
import { createPulseModule } from './pulse/index.js'
import { createPostgresQuickLinkStore, createQuickLinksApi } from './quick-links/index.js'
import { createGoogleCalendar, loadGoogleCalendarConfig } from './recruiting/channels/google.js'
import { createTokenCipher } from './recruiting/channels/token-cipher.js'
import { createWhatsAppMessenger, loadWhatsAppConfig } from './recruiting/channels/whatsapp.js'
import { createEcsSandbox, loadSandboxConfig } from './recruiting/coding/sandbox.js'
import { createRecruitingModule } from './recruiting/index.js'
import { createChannelMessenger, createUnavailableCalendar } from './recruiting/ports.js'
import { createMeetingRecorder, loadRecorderConfig } from './recruiting/recorder/client.js'
import { createS3Client, createS3RecordingObjects } from './recruiting/recorder/objects.js'
import { createElevenLabsTranscriber } from './recruiting/recorder/transcriber.js'
import { profileLockOf } from './recruiting/sourcing/profile-lock.js'
import { createVoiceClient, loadVoiceConfig } from './recruiting/trials/voice.js'
import { createReviewsModule } from './reviews/index.js'
import { AuditCopy, auditCopyConfigOf, createS3AuditStorage, pauseAuditCopy } from './security/audit-copy.js'
import { createKeyProvider, loadKeyConfig } from './security/keys.js'
import { FieldVault } from './security/vault.js'
import { createApp } from './server/app.js'
import {
  climateNoticeEnabled,
  createSlackConnections,
  createUnavailableSlackConnections,
  loadSlackConnectionsConfig,
  PostgresSlackClimateNotices,
  PostgresSlackConnectionStore,
  sendClimateNotice,
} from './slack/connections/index.js'
import { DirectMessages } from './slack/direct-messages/index.js'
import { createSlackModule, loadSlackConfig, slackSocketConfig } from './slack/index.js'
import { createOpeningLeaderNotice } from './slack/opening-leader.js'
import { createReferralNotice } from './slack/referral-notice.js'
import { SlackThreads } from './slack/threads.js'
import { createTimeOffDecisionNotice, createTimeOffNotice, type RoleHolders } from './slack/time-off.js'
import { createSlackChannelList, createSlackDirect, createSlackWebApi } from './slack/web-api.js'
import { createStandoutModule } from './standout/index.js'
import {
  pastReviewSource,
  positionSource,
  probationSource,
  reviewSource,
  workSource,
} from './standout/sources.js'
import { createPublicThemeRoutes, createThemeApi } from './theme/api.js'
import { setThemeStore } from './theme/index.js'
import { ThemeStore } from './theme/store.js'
import { createTimeModule, loadTimeConfig } from './time/index.js'
import { createTimeClockSlackHandler } from './time/own-clock/slack.js'

const config = loadConfig()
if (!config.databaseUrl) throw new Error('DATABASE_URL is required')
const pool = createPool(config.databaseUrl)
const themeStore = new ThemeStore(pool)
setThemeStore(themeStore)
await migrate(pool)
const backgroundLoops: Array<() => void> = []
const keyConfig = loadKeyConfig()
if (!keyConfig)
  throw new Error(
    'field encryption is not configured: set KMS_KEY_ARN_* and AWS_REGION, or FIELD_KEY_LOCAL outside production',
  )
const vault = await FieldVault.create(pool, createKeyProvider(keyConfig))
const core = new CoreStore(pool, vault)
const directoryPushConfig = directoryPushConfigOf(process.env)
if (directoryPushConfig) {
  const directoryPusher = new DirectoryPusher({ config: directoryPushConfig, source: core })
  directoryPusher.listen(core.events)
  backgroundLoops.push(() => directoryPusher.start())
} else console.warn('POLEN_DIRECTORY_KEY or POLEN_COLMEIA_URL is not set: the directory push is off')
const gatewayConfig = loadGatewayConfig()
const whatsapp = loadWhatsAppConfig()
const calendarConfig = loadGoogleCalendarConfig()
const { clientId, clientSecret, allowedDomains } = config.google
const tokenKey = process.env.RECRUITING_TOKEN_KEY
const voice = loadVoiceConfig(config.baseUrl)
const sandbox = config.sessionSecret ? loadSandboxConfig() : null
const mailbox =
  clientId && clientSecret && config.sessionSecret && tokenKey
    ? {
        clientId,
        clientSecret,
        baseUrl: config.baseUrl,
        stateSecret: config.sessionSecret,
        cipher: createTokenCipher(tokenKey),
        domain: allowedDomains[0],
      }
    : undefined
const gateway = gatewayConfig ? createModelGateway(gatewayConfig) : createUnconfiguredGateway()
const boardConfig = loadRequestBoardConfig()
const requestBoard = boardConfig ? createMcpRequestBoard(boardConfig) : undefined
const daysOff = async () =>
  (await pool.query<{ date: string }>('SELECT date FROM time_off_holidays')).rows.map((row) => row.date)
const flows = createFlowsModule({
  pool,
  core,
  gateway,
  board: requestBoard,
  daysOff,
  timeZone: process.env.TIME_ZONE || undefined,
})
if (!boardConfig)
  console.warn('REQUEST_BOARD_MCP_URL is not set: flow requests are not mirrored to the request board')
const calendar = calendarConfig
  ? createGoogleCalendar(calendarConfig, async (id) => (await core.getPerson(id))?.workEmail)
  : createUnavailableCalendar()
const recorderConfig = calendarConfig ? loadRecorderConfig() : undefined
const gupy = createGupyModule({ pool, vault })
if (!gupy.service.enabled) console.warn('GUPY_API_TOKEN is not set: the Gupy history import is off')
const recruiting = createRecruitingModule({
  pool,
  core,
  vault,
  gateway,
  policies: { draftForCandidate: (question) => policies.service.draftForCandidate(question) },
  openingHistory: gupy.openingHistory,
  baseUrl: config.baseUrl,
  messenger: createChannelMessenger({ whatsapp: whatsapp ? createWhatsAppMessenger(whatsapp) : undefined }),
  calendar,
  voice: voice ? { client: createVoiceClient(voice.apiKey), config: voice } : null,
  coding: sandbox
    ? {
        baseUrl: config.baseUrl,
        agentSecret: config.sessionSecret as string,
        sandbox: createEcsSandbox(sandbox, new ECSClient({ region: sandbox.region })),
        network: {
          proxyUrl: sandbox.proxyUrl,
          gatewayUrl: sandbox.gatewayUrl,
          internetProxyUrl: sandbox.internet?.proxyUrl ?? null,
        },
        remoteMcp: sandbox.remoteMcp,
        upstream: gatewayConfig ? { baseUrl: gatewayConfig.baseUrl, apiKey: gatewayConfig.apiKey } : null,
      }
    : null,
  whatsapp,
  mailbox,
  admissionOf: async (applicationId) => {
    const request = await flows.engine.findOpen('admission', `application:${applicationId}`)
    if (!request) return null
    const steps = await flows.engine.stepsOf(request.id)
    return {
      requestId: request.id,
      steps: steps.map((step) => ({ key: step.key, name: step.definition.name, status: step.status })),
    }
  },
  sourcing: config.sessionSecret
    ? {
        baseUrl: config.baseUrl,
        secret: config.sessionSecret,
        onlyProfiles: profileLockOf(process.env.SOURCING_ONLY_PROFILES),
      }
    : null,
  recorder: recorderConfig
    ? {
        client: createMeetingRecorder(recorderConfig),
        objects: createS3RecordingObjects(recorderConfig.bucket, createS3Client(recorderConfig.region)),
        transcriber: process.env.ELEVENLABS_API_KEY
          ? createElevenLabsTranscriber(process.env.ELEVENLABS_API_KEY)
          : null,
        guestEmail: recorderConfig.accountEmail,
      }
    : null,
  linkedIn:
    process.env.LINKEDIN_SERVICE_URL &&
    process.env.LINKEDIN_SERVICE_TOKEN &&
    process.env.LINKEDIN_WEBHOOK_SECRET
      ? {
          baseUrl: process.env.LINKEDIN_SERVICE_URL,
          token: process.env.LINKEDIN_SERVICE_TOKEN,
          webhookSecret: process.env.LINKEDIN_WEBHOOK_SECRET,
          access:
            process.env.LINKEDIN_ACCESS_CLIENT_ID && process.env.LINKEDIN_ACCESS_CLIENT_SECRET
              ? {
                  clientId: process.env.LINKEDIN_ACCESS_CLIENT_ID,
                  clientSecret: process.env.LINKEDIN_ACCESS_CLIENT_SECRET,
                }
              : null,
        }
      : null,
})
backgroundLoops.push(() => recruiting.startReferrals())
backgroundLoops.push(() => recruiting.startFeedback())
if (recorderConfig) backgroundLoops.push(() => recruiting.startRecorder())
if (calendarConfig) backgroundLoops.push(() => recruiting.startInterviewTimes())
if (gatewayConfig) {
  backgroundLoops.push(() => recruiting.startSourcing())
  backgroundLoops.push(() => recruiting.startInternal())
  backgroundLoops.push(() => recruiting.startScreening())
  backgroundLoops.push(() => recruiting.startRequests())
  if (mailbox) backgroundLoops.push(() => recruiting.startReplies())
  if (voice || sandbox) backgroundLoops.push(() => recruiting.startTrials(60_000))
  if (sandbox) backgroundLoops.push(() => recruiting.startCoding())
} else console.warn('AI_GATEWAY_API_KEY is not set: recruiting agents are off')
for (const [name, configured] of Object.entries({
  whatsapp,
  email: mailbox,
  calendar: calendarConfig,
  voice,
  coding: sandbox,
  'interview recorder': recorderConfig,
})) {
  if (!configured) console.warn(`recruiting ${name} channel is not configured`)
}
const accountsConfig = loadAccountsConfig()
const signatreeConfig = loadSignatreeConfig()
if (!signatreeConfig) console.warn('signatree is not configured: admission contracts go by hand')
const admission = config.sessionSecret
  ? createAdmissionModule({
      directHire: (input) => recruiting.store.createDirectHire(input),
      engine: flows.engine,
      core,
      hires: recruiting.hires,
      calendar,
      gateway,
      actions: new AgentActionLog(pool),
      linkSecret: config.sessionSecret,
      baseUrl: config.baseUrl,
      emailDomain: allowedDomains[0] ?? null,
      signatree: signatreeConfig
        ? {
            client: createSignatree(signatreeConfig),
            templates: signatreeConfig.templates,
            areaId: signatreeConfig.areaId,
            companySigners: signatreeConfig.companySigners,
            witnesses: signatreeConfig.witnesses,
          }
        : undefined,
      access: {
        personAccess: (personId) => access.personAccess(personId),
        openTasks: async (personId) => {
          const person = await core.getPerson(personId)
          if (person) await access.service.reconcile(person)
        },
        openTasksFor: (personId) => access.openTasksFor(personId),
        ...(accountsConfig.arrivalGrants
          ? {
              runGrants: (personId: string) => access.runArrivalGrants(personId),
              signUpSystems: SIGN_UP_SYSTEMS,
            }
          : {}),
      },
      slackSignupUrl: slackSignupUrlOf(process.env),
      documentsWhatsApp: process.env.ADMISSION_WHATSAPP === 'on',
      documentsTemplate: process.env.ADMISSION_WHATSAPP_TEMPLATE || null,
      timeZone: process.env.TIME_ZONE || undefined,
      notify: notifyPerson,
    })
  : undefined
if (admission) {
  recruiting.conversation.onHiredMessage((applicationId, message) =>
    admission.conversation.receive(applicationId, message),
  )
  recruiting.conversation.onHiredHandBack((applicationId) => admission.conversation.resume(applicationId))
  recruiting.conversation.onHiredOpen((applicationId) => admission.conversation.isOpen(applicationId))
  recruiting.onHired(admission.onHired)
  admission.listen(core.events)
} else console.warn('SESSION_SECRET is not set: admissions are off')
const slackConfig = loadSlackConfig()
const employerBrand = createEmployerBrandModule({
  pool,
  gateway: gatewayConfig ? gateway : null,
  actions: new AgentActionLog(pool),
  slack: slackConfig ? createSlackWebApi(slackConfig.botToken) : null,
  company:
    process.env.EMPLOYER_BRAND_COMPANY?.trim() ||
    process.env.ORG_NAME?.trim() ||
    'the company named in the search terms',
  baseUrl: config.baseUrl,
  timeZone: process.env.TIME_ZONE || undefined,
})
backgroundLoops.push(() => employerBrand.start())
const careers = {
  page: createPublicCareers({ openings: recruiting.openingsSource }),
  reviewAlerts: employerBrand.reviewAlerts,
  pages: createPagesModule({ people: core, repository: createPostgresPagesRepository(pool) }),
}
if (!careers.page) console.warn('CAREERS_CONTENT is not set: the careers page is off')
if (!careers.reviewAlerts) console.warn('the employer review alert is not configured')
const time = createTimeModule({
  config: loadTimeConfig(),
  people: core,
  timeline: core,
  storage: { pool, vault },
})
const accounts = createAccountsModule({
  config: accountsConfig,
  people: core,
  recoveryEmail: (personId) =>
    core.readFieldAsAgent('access', personId, 'personal_email', 'google_account_recovery'),
})
if (accounts.readings.configured.length === 0)
  console.warn('no account reader is configured: Acessos shows only what the people team marks')
const access = createAccessModule({
  people: core,
  timeline: core,
  pool,
  readings: accounts.readings,
  registry: core,
  executors: accounts.executors,
  executorsReady: () => accounts.executorsReady(),
  readNow:
    accounts.readings.configured.length > 0 ? async () => (readLoop ? readLoop.runNow() : false) : undefined,
})
let executorsWereReady = accounts.executorsReady()
accounts.afterRead(async (systems) => {
  await access.registerSystems(systems)
  if (!executorsWereReady && accounts.executorsReady()) {
    await access.reconcileAll()
    executorsWereReady = true
  }
  await access.retryLimited()
  if (accountsConfig.arrivalGrants) await access.closeSignedUp(SIGN_UP_SYSTEMS)
})
const readLoop = accounts.start()
if (accountsConfig.executorMode !== 'on')
  console.warn(
    'ACCESS_EXECUTOR_MODE is not on: the approval removes only from the systems the Colmeia reaches',
  )
const techBotConfig = accountsConfig.executorMode === 'on' ? undefined : loadTechBotConfig()
let sendFlowMessages: () => void = () => undefined
const offboarding = createOffboardingModule({
  pool,
  vault,
  roles: { holders: (role) => sessions.holders(role) },
  engine: flows.engine,
  core,
  gateway,
  actions: new AgentActionLog(pool),
  calendar,
  access,
  techBot: techBotConfig
    ? { bot: createSlackTechBot(techBotConfig), githubLogin: (person) => accounts.githubLogin(person) }
    : undefined,
  exits: accounts.exits,
  personalMail: recruiting.personalMail,
  timeZone: process.env.TIME_ZONE || undefined,
  maxWorkedNoticeDays: Number(process.env.OFFBOARDING_MAX_WORKED_NOTICE_DAYS) || undefined,
  notify: notifyPerson,
  baseUrl: config.baseUrl,
  contractType: async (personId) =>
    (await time.contracts.listContractTypes([personId])).get(personId) ?? null,
  asked: () => sendFlowMessages(),
  daysOff,
})
backgroundLoops.push(() => offboarding.reminder.start())
backgroundLoops.push(() => offboarding.cutoff?.start())
backgroundLoops.push(() => offboarding.exits?.start())
backgroundLoops.push(() => offboarding.files?.start())
const learning = createLearningModule({
  people: core,
  timeline: core,
  pool,
  vault,
  gateway,
  actions: new AgentActionLog(pool),
  notify: notifyPerson,
  baseUrl: config.baseUrl,
  config: loadLearningConfig(),
})
async function notifyPerson(personId: string, text: string): Promise<boolean> {
  const person = await core.getPerson(personId)
  if (!slackConfig || !person || person.status === 'offboarded') return false
  const direct = createSlackDirect(slackConfig.botToken)
  const userId = await direct.userByEmail(person.workEmail.toLowerCase())
  if (!userId) return false
  await direct.direct(userId, { text })
  return true
}
recruiting.conversation.onCandidateNotice(notifyPerson)
const phone = phoneNotifierOf(process.env, config.baseUrl)
if (slackConfig) {
  const timeOffNotices = {
    core,
    direct: createSlackDirect(slackConfig.botToken),
    baseUrl: config.baseUrl,
    roles: { holders: (role) => sessions.holders(role) } satisfies RoleHolders,
    phone,
  }
  const notifyTimeOff = createTimeOffNotice(timeOffNotices)
  const notifyTimeOffDecision = createTimeOffDecisionNotice(timeOffNotices)
  time.onTimeOffRequested(async (request) => {
    await notifyTimeOff(request)
  })
  time.onTimeOffDecided(async (decision) => {
    await notifyTimeOffDecision(decision)
  })
  const notifyOpeningLeader = createOpeningLeaderNotice(timeOffNotices)
  recruiting.onLeaderNews(async (news) => {
    await notifyOpeningLeader(news)
  })
  const notifyReferrer = createReferralNotice(timeOffNotices)
  recruiting.onReferralNews((news) => notifyReferrer(news))
}
const sessions = new SessionStore(pool, Date.now, {
  sensitiveTtlMs: SENSITIVE_SESSION_TTL_MS,
  earlyAccess: config.earlyAccess,
})
const endedRoles = await sessions.endUnlistedRoles(config.roleGrants)
if (endedRoles > 0) console.log(`roles ended because they left ROLE_GRANTS: ${endedRoles}`)
const handoff = {
  core,
  steps: (requestId: string) => flows.engine.stepsOf(requestId),
  roles: sessions,
  board: requestBoard,
  itBoard: process.env.IT_REQUEST_BOARD || null,
  direct: slackConfig ? createSlackDirect(slackConfig.botToken) : undefined,
  timeZone: process.env.TIME_ZONE || 'America/Sao_Paulo',
  openBeforeDeletion: offboarding.openBeforeDeletion,
  linkTo: offboarding.linkTo,
}
if (admission) flows.engine.addActions('admission', createHandoffActions(handoff, 'admission'))
if (admission && handoff.direct) admission.journey.connectSlack(handoff.direct)
flows.engine.addActions(
  'offboarding',
  offboarding.service.withRevocationApproval(createHandoffActions(handoff, 'offboarding')),
)
if (!handoff.itBoard)
  console.warn('IT_REQUEST_BOARD is not set: requests to IT stay as drafts for Gente to send')
const promotion = createPromotionModule({
  engine: flows.engine,
  core,
  gateway,
  actions: new AgentActionLog(pool),
  direct: slackConfig ? createSlackDirect(slackConfig.botToken) : undefined,
})
const launches = createLaunchesModule({ pool })
const conversationsToken = loadConversationsToken()
const listening = createListeningModule({
  pool,
  core,
  vault,
  roles: sessions,
  slack: slackConfig
    ? { direct: createSlackDirect(slackConfig.botToken), threads: new SlackThreads(pool) }
    : null,
  baseUrl: config.baseUrl,
  timeZone: process.env.TIME_ZONE || undefined,
})
backgroundLoops.push(() => listening.start())
const conversations = createConversationsModule({
  pool,
  core,
  vault,
  gateway,
  inboundToken: conversationsToken,
  slack: slackConfig ? { direct: createSlackDirect(slackConfig.botToken) } : null,
  baseUrl: config.baseUrl,
  feedbackNoticesTo: noticeAudienceOf(process.env.FEEDBACK_NOTICE_EMAILS),
  launches: launches.store,
  calendar: calendarConfig ? createMeetingCalendar(calendarConfig) : null,
  agenda: {
    async agendaOf(personId) {
      const [plan, recentFeedback] = await Promise.all([
        development.activePlanOf(personId),
        feedback.service.recentCount(personId),
      ])
      return agendaLines({ plan, recentFeedback })
    },
  },
  timeZone: process.env.TIME_ZONE || undefined,
})
if (!conversations.hookRoutes)
  console.warn('CONVERSATIONS_INBOUND_TOKEN is not set: meeting recorders cannot send conversations')
if (!conversations.notices) console.warn('SLACK_BOT_TOKEN is not set: conversation reminders are off')
const evidence = createEvidenceModule({
  pool,
  core,
  accounts: accountsConfig,
  readings: accounts.readings,
  slackAvailable: () => slackConnections.available,
  conversations: conversations.service,
})
const reviews = createReviewsModule({
  pool,
  core,
  vault,
  gateway,
  hiring: {
    async applicationOf(personId) {
      const admissions = await flows.engine.ofPerson('admission', personId)
      const ref = admissions.find((request) => request.subjectRef.startsWith('application:'))?.subjectRef
      return ref ? ref.slice('application:'.length) : null
    },
    evidence: (applicationId) => recruiting.evidence.ofApplication(applicationId),
    partnerOf: (applicationId) => recruiting.evidence.partnerOf(applicationId),
  },
  interviews: (viewer, applicationId) => recruiting.interviewNotes(viewer, applicationId),
  activity: conversations.service,
  evidence: evidence.evidence,
  slack: slackConfig
    ? { direct: createSlackDirect(slackConfig.botToken), threads: new SlackThreads(pool) }
    : null,
  baseUrl: config.baseUrl,
  timeZone: process.env.TIME_ZONE || undefined,
})
reviews.listen(core.events)
const journeys = createJourneyModule({
  engine: flows.engine,
  core,
  contentsOf: (personIds) => learning.service.onboardingOf(personIds),
  probationOf: (personIds) => reviews.probation.datesOf(personIds),
  meetingsOf: async (request) => (admission ? admission.journey.meetingsOf(request) : []),
  timeZone: process.env.TIME_ZONE || undefined,
})
const development = createDevelopmentModule({
  pool,
  core,
  vault,
  gateway,
  evidence: evidence.evidence,
  tracks: learning.service,
  slack: slackConfig ? { direct: createSlackDirect(slackConfig.botToken) } : null,
  baseUrl: config.baseUrl,
  timeZone: process.env.TIME_ZONE || undefined,
})
development.listen(core.events)
recruiting.internal.connect({
  signals: {
    inProbation: (personId) => reviews.inProbation(personId),
    lastReview: (personId) => reviews.performance.lastSigned(personId),
    aims: (personId) => development.service.aims(personId),
    probation: (personId) => reviews.lastProbation(personId),
  },
  direct: slackConfig ? createSlackDirect(slackConfig.botToken) : null,
})
const memory = createMemoryModule({
  pool,
  core,
  vault,
  gateway,
  baseUrl: config.baseUrl,
  timeZone: process.env.TIME_ZONE || undefined,
})
const pulse = createPulseModule({
  pool,
  core,
  vault,
  gateway,
  slack: slackConfig
    ? { direct: createSlackDirect(slackConfig.botToken), threads: new SlackThreads(pool) }
    : null,
  baseUrl: config.baseUrl,
  launches: launches.store,
  roles: sessions,
  slackClimate: slackConfig
    ? { botToken: slackConfig.botToken, connected: () => slackConnections.listConnected() }
    : null,
  timeZone: process.env.TIME_ZONE || undefined,
  personBrief: (personId) => memory.brief(personId),
})
const feedback = createFeedbackModule({
  heard: conversations.heard,
  pool,
  core,
  vault,
  gateway,
  launches: launches.store,
  slack: slackConfig
    ? { direct: createSlackDirect(slackConfig.botToken), threads: new SlackThreads(pool) }
    : null,
  baseUrl: config.baseUrl,
})
conversations.service.onNote(async (personId) => {
  await feedback.service.suggestAfterNote(personId)
})
const policies = createPoliciesModule({
  pool,
  core,
  gateway,
  slack: slackConfig ? createSlackDirect(slackConfig.botToken) : null,
  actions: new AgentActionLog(pool),
  baseUrl: config.baseUrl,
  timeZone: process.env.TIME_ZONE || undefined,
})
const insights = createInsightsModule({
  pool,
  core,
  launches: launches.store,
  systemReader: { personId: '00000000-0000-0000-0000-000000000000', roles: ['people_team'] },
  sources: {
    async funnel() {
      const openings = await recruiting.store.listOpenings({ status: 'open' })
      const facts = await recruiting.store.funnelFacts(openings.map((opening) => opening.id))
      return openings.map((opening) => ({
        id: opening.id,
        title: opening.title,
        team: opening.teamName,
        status: opening.status,
        hiringManagerId: opening.hiringManagerId,
        stages: opening.stages.map((stage) => ({ key: stage.key, name: stage.name, owner: stage.owner })),
        applications: facts.filter((fact) => fact.openingId === opening.id),
      }))
    },
    hiringPace: gupy.hiringPace,
    overdueContacts: () => conversations.service.overdueContacts(),
    async surveys(viewer) {
      return (await pulse.service.list(viewer)).map((survey) => ({
        id: survey.id,
        name: survey.name,
        status: survey.status,
        closesOn: survey.closesOn,
        invited: survey.counts.invited - survey.counts.unreachable,
        answered: survey.counts.answered,
      }))
    },
    async balances(viewer) {
      const board = await time.timeOff.board(viewer, { scope: 'company' })
      return board.balancesDue.map((balance) => ({
        personId: balance.personId,
        deadline: balance.deadline,
        scheduled: balance.scheduled !== null,
        estimated: balance.estimated,
      }))
    },
  },
  slack: slackConfig ? createSlackDirect(slackConfig.botToken) : null,
  actions: new AgentActionLog(pool),
  baseUrl: config.baseUrl,
  timeZone: process.env.TIME_ZONE || undefined,
})
const pastReviews = createPastReviewsModule({ pool, core, vault })
const standout = createStandoutModule({
  pool,
  core,
  vault,
  gateway,
  sources: [
    reviewSource(reviews.performance),
    pastReviewSource(pastReviews.service),
    probationSource(reviews.probation),
    positionSource(core),
    workSource(evidence.service),
  ],
  async daysWithoutConversation(person) {
    const { contacts } = await conversations.service.overdueContacts()
    return contacts.find((contact) => contact.personId === person.id)?.days ?? null
  },
})
await conversations.seedStarter()
await flows.engine.seedStarters()
backgroundLoops.push(
  () => flows.engine.startTicker(),
  () => {
    flows.engine
      .wakeStale(new Set([...handoffSpecs.map((spec) => spec.key), 'draft_signature', 'prepare_access']))
      .then((woken) => {
        if (woken) console.log(`flow steps woken after boot: ${woken}`)
      })
      .catch((error: unknown) => console.error('flow wake after boot failed', error))
    flows.engine
      .refreshPendingNotes(pendingReadyNote)
      .then((refreshed) => {
        if (refreshed) console.log(`flow notes refreshed after boot: ${refreshed}`)
      })
      .catch((error: unknown) => console.error('flow note refresh after boot failed', error))
    flows.engine
      .refreshDueDates()
      .then((refreshed) => {
        if (refreshed) console.log(`flow deadlines moved to working days after boot: ${refreshed}`)
      })
      .catch((error: unknown) => console.error('flow deadline refresh after boot failed', error))
  },
  () => {
    new ListeningStore(pool)
      .ledger()
      .then((rows) => console.log(`listening reports by people: ${JSON.stringify(rows)}`))
      .catch((error: unknown) => console.error('listening report ledger failed', error))
  },
  () => time.startSync(),
  () => learning.startDispatch(),
  () => learning.startReminders(),
  () => reviews.start(),
  () => development.start(),
  () => pulse.start(),
  () => feedback.start(),
  () => conversations.start(),
  () => insights.start(),
  () => standout.start(),
  () => gupy.start(),
)
access.listen(core.events)
if (slackConfig) {
  const gateway = gatewayConfig ? createModelGateway(gatewayConfig) : createUnconfiguredGateway()
  const offboardingDoor = offboardingSlack({
    service: offboarding.service,
    mail: offboarding.mail,
    linkTo: offboarding.linkTo,
    ownPage: offboarding.ownPage,
    engine: flows.engine,
    core,
    gateway,
    actions: new AgentActionLog(pool),
    viewerOf: (personId) => sessions.viewerOf(personId),
  })
  const promotionDoor = promotionSlack({
    service: promotion.service,
    engine: flows.engine,
    core,
    gateway,
    actions: new AgentActionLog(pool),
    viewerOf: (personId) => sessions.viewerOf(personId),
  })
  const flowSlack = new FlowSlack({
    engine: flows.engine,
    core,
    direct: createSlackDirect(slackConfig.botToken),
    threads: new SlackThreads(pool),
    roles: sessions,
    kinds: [offboardingDoor.kind, promotionDoor.kind],
    phone,
  })
  sendFlowMessages = () => flowSlack.soon()
  backgroundLoops.push(() => flowSlack.start())
  const openingApproval = recruiting.approvalSlack({
    direct: createSlackDirect(slackConfig.botToken),
    channels: createSlackChannelList(slackConfig.botToken),
    threads: new SlackThreads(pool),
    roles: sessions,
    baseUrl: config.baseUrl,
    phone,
  })
  backgroundLoops.push(() => openingApproval.start())
  const socketConfig = slackSocketConfig(slackConfig)
  if (socketConfig) {
    const slack = createSlackModule({
      config: socketConfig,
      pool,
      gateway,
      async viewerByEmail(email) {
        const people = await core.listPeople()
        const person = people.find((p) => p.workEmail.toLowerCase() === email && p.status !== 'offboarded')
        return person ? sessions.viewerOf(person.id) : undefined
      },
      handlers: [
        recruiting.slackHandler(config.baseUrl),
        openingApproval.handler(),
        reviews.slackHandler(),
        pulse.slackHandler(),
        feedback.slackHandler(),
        listening.slackHandler(),
        memory.slackHandler(),
        offboardingDoor.handler,
        promotionDoor.handler,
        flowSlack.handler(),
        ...policies.slackHandlers(),
        createTimeClockSlackHandler(time.clock),
      ],
      signInUrl: config.baseUrl,
    })
    backgroundLoops.push(() => slack.start())
  } else
    console.warn('SLACK_APP_TOKEN is not set: requests from Slack are off, outgoing messages still go out')
} else console.warn('SLACK_BOT_TOKEN is not set: Slack is off')
const slackConnectionsConfig = loadSlackConnectionsConfig()
const slackTokenKey = process.env.SLACK_TOKEN_KEY || tokenKey
const slackConnections =
  slackConnectionsConfig && slackConfig && config.sessionSecret && slackTokenKey
    ? createSlackConnections({
        config: slackConnectionsConfig,
        botToken: slackConfig.botToken,
        baseUrl: config.baseUrl,
        stateSecret: config.sessionSecret,
        cipher: createTokenCipher(slackTokenKey),
        store: new PostgresSlackConnectionStore(pool),
        people: core,
        sessions,
      })
    : createUnavailableSlackConnections()
if (slackConnections.available && slackConfig && climateNoticeEnabled(process.env)) {
  const connectionStore = new PostgresSlackConnectionStore(pool)
  void sendClimateNotice({
    connected: async () => connectionStore.listSealed(),
    notices: new PostgresSlackClimateNotices(pool),
    direct: createSlackDirect(slackConfig.botToken),
    people: core,
    baseUrl: config.baseUrl,
  }).then(
    (totals) => console.log(`slack climate notice: ${totals.sent} sent, ${totals.failed} failed`),
    () => console.error('slack climate notice failed'),
  )
}
if (!slackConnections.available)
  console.warn(
    'personal Slack connections are off: set SLACK_CLIENT_ID, SLACK_CLIENT_SECRET, SLACK_BOT_TOKEN, SESSION_SECRET and SLACK_TOKEN_KEY (or RECRUITING_TOKEN_KEY)',
  )
if (slackConnections.available && gatewayConfig) {
  const climateSignals = pulse.signals
  const directMessages = new DirectMessages({
    connections: slackConnections,
    people: core,
    contacts: conversations.service,
    actions: new AgentActionLog(pool),
    onDay: climateSignals ? (day) => climateSignals.readDirectDay(day) : undefined,
    timeZone: process.env.TIME_ZONE || undefined,
  })
  backgroundLoops.push(() => directMessages.start())
}
const WARM_LIMIT_MS = 60_000
const bootedAt = Date.now()
let warmed = false
void conversations.keepCalendarsWarm().finally(() => {
  warmed = true
})
const app = createApp(
  {
    config,
    core,
    sessions,
    recruiting,
    flows,
    admission,
    journeys,
    offboarding,
    promotion,
    org: createOrgModule({
      pool,
      core,
      roomCalendar: calendarConfig
        ? createGoogleRoomCalendar(calendarConfig, fetch, recorderConfig?.accountEmail)
        : null,
      timeZone: process.env.TIME_ZONE || undefined,
    }),
    careers,
    time,
    access,
    photos: accounts.photoRoutes(core),
    accessExecutor: accounts.executorRoutes({ people: core, domains: allowedDomains }),
    learning,
    peopleImport: createPeopleImportRoutes({
      core,
      allowedDomains,
      today: () => localDay(new Date(), process.env.TIME_ZONE || 'America/Sao_Paulo'),
    }),
    conversations,
    mcp: { store: createPostgresOAuthStore(pool) },
    reviews,
    development,
    pulse,
    listening,
    memory,
    insights,
    gupy,
    pastReviews,
    standout,
    employerBrand,
    policies,
    launches,
    feedback,
    evidenceSources: evidence.routes,
    peopleRequests: createPeopleRequestsApi({
      people: core,
      reader: peopleRequestsReaderOf(accountsConfig.internal.propolis),
    }),
    quickLinks: createQuickLinksApi({
      store: createPostgresQuickLinkStore(pool),
      contracts: time.contracts,
    }),
    positions: createPositionsModule({
      core,
      catalog: new PositionCatalog(pool),
      access: access.service,
      learning: learning.service,
      merges: new PositionMerges(pool),
      openRequests: (ids) =>
        new FlowRequestStore(pool).countOpenMentions(['admission', 'position_change'], ids),
      writePackage: writePackageItems,
      writeOwnPackages,
      writeTrackPositions,
    }).routes,
    agentWork: createAgentWorkApi({ source: new AgentActionLog(pool) }),
    slackConnections,
    theme: {
      api: createThemeApi(themeStore),
      publicRoutes: createPublicThemeRoutes(themeStore),
    },
  },
  () => warmed || Date.now() - bootedAt > WARM_LIMIT_MS,
)
if (!config.sessionSecret || !googleEnabled(config.google))
  console.warn('Google sign-in is not configured: MCP is off')
const auditCopyConfig = auditCopyConfigOf(process.env)
if (auditCopyConfig) {
  const auditCopy = new AuditCopy({
    pool,
    storage: createS3AuditStorage(auditCopyConfig.bucket, new S3Client({ region: auditCopyConfig.region })),
  })
  backgroundLoops.push(() => auditCopy.start())
} else {
  console.warn('AUDIT_COPY_BUCKET is not set: the audit stays only in the database')
  backgroundLoops.push(() => {
    pauseAuditCopy(pool).catch((error: unknown) => console.error('audit copy pause failed', error))
  })
}
const server = serve({ fetch: app.fetch, port: config.port }, (info) => {
  console.log(`colmeia listening on ${info.port}`)
})
runAsLeader({
  key: BACKGROUND_LOOPS_LOCK,
  connect: connectLockSession(config.databaseUrl),
  onLead() {
    console.log('this copy runs the background loops')
    for (const start of backgroundLoops) start()
  },
  onLost(error) {
    console.error('lost the background loops lock; exiting so another copy takes over', error)
    process.exit(1)
  },
})
const terminalRelay = recruiting.terminalRelay((req) => sessions.viewer(sessionTokenOf(req.headers.cookie)))
server.on('upgrade', (req, socket, head) => {
  terminalRelay(req, socket, head)
    .then((handled) => {
      if (!handled) socket.destroy()
    })
    .catch(() => socket.destroy())
})
