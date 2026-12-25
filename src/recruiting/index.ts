import { Hono } from 'hono'
import { AgentActionLog } from '../agents/actions.js'
import type { ModelGateway } from '../agents/gateway.js'
import type { CoreStore } from '../core/store.js'
import type { Pool } from '../db/pool.js'
import { FlowStore } from '../flows/store.js'
import type { FieldVault } from '../security/vault.js'
import type { SlackChannelList } from '../slack/web-api.js'
import { createPublicRecruitingApi, createRecruitingApi, createRecruitingHooks } from './api.js'

export type { AdmissionLookup, ConversationAdmission } from './api.js'

import type { AdmissionLookup } from './api.js'
import { createApprovalDeliveryRoutes, createApprovalDeliveryStore } from './approval-delivery.js'
import { AssessmentsService } from './assessments.js'
import type { WhatsAppConfig } from './channels/whatsapp.js'
import { type AgentFactory, createAgentClient, replyLimits } from './coding/agent.js'
import { createCodingPeopleRoutes, createCodingPublicRoutes } from './coding/api.js'
import { codingFunnel } from './coding/decisions.js'
import { createSandboxGatewayRoutes } from './coding/gateway.js'
import { CodingInvites } from './coding/invites.js'
import { type openMcpStream, relayMcpCall, type relayStreamMessage } from './coding/mcp-relay.js'
import { createTerminalRelay, type ViewerOf } from './coding/relay.js'
import type { SandboxDriver, SandboxNetwork } from './coding/sandbox.js'
import { CodingService } from './coding/service.js'
import { CodingStore } from './coding/store.js'
import { logFailure, type PolicyLookup, RecruitingContext } from './context.js'
import { ConversationService } from './conversation.js'
import { createRecruitingEvidence } from './evidence.js'
import { FunnelService } from './funnel.js'
import { createRecruitingHires } from './hires.js'
import type { OpeningHistory } from './history.js'
import { InclusionService } from './inclusion.js'
import { createInternalRoutes } from './internal/api.js'
import { InsiderService, InsiderStore } from './internal/applicant.js'
import { InternalMatchService } from './internal/service.js'
import { InternalMatchStore } from './internal/store.js'
import { type LeaderNews, type LeaderNewsListener, moveNews, readingNews } from './leader-news.js'
import { type MailboxConfig, Mailboxes, unavailableMailboxRoutes } from './mailboxes.js'
import { createMessageApprovalRoutes, createMessageApprovalStore } from './message-approval.js'
import { createLeaderOpeningRoutes, LeaderOpenings } from './mine.js'
import { OpeningsService } from './openings.js'
import { createRecruitingOpeningsSource } from './openings-source.js'
import { type Calendar, type CandidateMessenger, type TrialProvider, TrialUnavailableError } from './ports.js'
import { createInterviewRecordingRoutes } from './recorder/api.js'
import type { MeetingRecorder } from './recorder/client.js'
import type { RecordingObjects } from './recorder/objects.js'
import { InterviewRecorder } from './recorder/service.js'
import { InterviewRecordingStore } from './recorder/store.js'
import type { AudioTranscriber } from './recorder/transcriber.js'
import { createPublicReferralRoutes, createReferralRoutes } from './referrals/api.js'
import { type ReferralNewsListener, ReferralService } from './referrals/service.js'
import { ReferralStore } from './referrals/store.js'
import { OpeningRequests } from './requests.js'
import { ScreeningService } from './screening.js'
import type { RecruitingServices } from './services.js'
import { OpeningSetupService } from './setup.js'
import { createOpeningSlackHandler } from './slack.js'
import { type OpeningApprovalDeps, OpeningApprovalSlack } from './slack-approval.js'
import { createLinkedInHookRoutes, createOptOutRoutes, createSourcingRoutes } from './sourcing/api.js'
import { LinkedInAccountStore, LinkedInClient, type LinkedInConfig } from './sourcing/linkedin.js'
import { type SourcingConfig, SourcingService } from './sourcing/service.js'
import { ProspectStore } from './sourcing/store.js'
import { RecruitingStore } from './store.js'
import { createTrialHookRoutes, createTrialPeopleRoutes, createTrialPublicRoutes } from './trials/api.js'
import { readCallBoard } from './trials/board.js'
import { CallsService } from './trials/calls.js'
import { CallPlans } from './trials/plan.js'
import { TrialStore } from './trials/store.js'
import type { VoiceClient, VoiceConfig } from './trials/voice.js'
import { RecruitingViews } from './views.js'
import { createWritingAssessmentRoutes } from './writing/api.js'
import { WritingAssessmentsService } from './writing/service.js'
import { WritingAssessmentStore } from './writing/store.js'

export type RecruitingModuleDeps = {
  pool: Pool
  core: CoreStore
  vault: FieldVault
  gateway: ModelGateway
  messenger: CandidateMessenger
  calendar: Calendar
  trials?: TrialProvider
  voice?: { client: VoiceClient; config: VoiceConfig } | null
  coding?: CodingConfig | null
  now?: () => Date
  screenOnApply?: boolean
  whatsapp?: WhatsAppConfig
  mailbox?: MailboxConfig
  sourcing?: SourcingConfig | null
  recorder?: InterviewRecorderConfig | null
  linkedIn?: LinkedInConfig | null
  fetch?: typeof fetch
  policies?: PolicyLookup | null
  openingHistory?: OpeningHistory | null
  admissionOf?: AdmissionLookup
  baseUrl?: string
}

export type InterviewRecorderConfig = {
  client: MeetingRecorder
  objects: RecordingObjects
  transcriber: AudioTranscriber | null
  guestEmail: string | null
}

export type CodingConfig = {
  baseUrl: string
  agentSecret: string
  sandbox: SandboxDriver | null
  network: SandboxNetwork | null
  upstream: { baseUrl: string; apiKey: string } | null
  remoteMcp?: boolean
  relayMcp?: typeof relayMcpCall
  openStream?: typeof openMcpStream
  relayMessage?: typeof relayStreamMessage
  agents?: AgentFactory
}

const unavailableTrials: TrialProvider = {
  async invite(input) {
    throw new TrialUnavailableError(input.kind)
  },
  async outcome(kind) {
    throw new TrialUnavailableError(kind)
  },
}

export function createRecruitingModule(deps: RecruitingModuleDeps) {
  const store = new RecruitingStore(deps.pool, deps.vault)
  const mailboxes = deps.mailbox ? new Mailboxes(store, deps.core, deps.mailbox, deps.fetch) : undefined
  const email = mailboxes?.messenger()
  const messenger: CandidateMessenger = {
    send: (message) => (message.channel === 'email' && email ? email : deps.messenger).send(message),
  }
  const messageApproval = createMessageApprovalStore(deps.pool)
  const context = new RecruitingContext({
    core: deps.core,
    store,
    flows: new FlowStore(deps.pool),
    gateway: deps.gateway,
    actions: new AgentActionLog(deps.pool),
    messenger,
    calendar: deps.calendar,
    now: deps.now,
    recording: deps.recorder ? { guestEmail: deps.recorder.guestEmail } : null,
    policies: deps.policies ?? null,
    openingHistory: deps.openingHistory ?? null,
    messageApproval,
    baseUrl: deps.baseUrl,
  })
  const referrals = new ReferralService({
    referrals: new ReferralStore(deps.pool, deps.vault),
    store,
    core: deps.core,
    messenger,
    leaderStillLeads: (opening) => context.leaderStillLeads(opening),
    baseUrl: deps.baseUrl ?? '',
    now: () => context.now(),
  })
  const hiredListeners: ((applicationId: string, hiredBy: string) => Promise<void>)[] = []
  const leaderListeners: LeaderNewsListener[] = []
  const tellLeader = async (news: LeaderNews | null) => {
    if (!news) return
    const opening = await store.getOpening(news.openingId)
    if (!opening || !(await context.leaderStillLeads(opening))) return
    for (const listener of leaderListeners) {
      await listener(news).catch(logFailure('leader news', news.applicationId))
    }
  }
  const funnel = new FunnelService(context, {
    onRestored: (loaded) => conversation.start(loaded),
    onMoved: async (loaded, movedBy, trialPlan, byEmail) => {
      await conversation.entered(loaded, trialPlan, byEmail)
      await tellLeader(await moveNews(store, loaded.application.id, movedBy))
    },
    onHired: async (applicationId, hiredBy) => {
      for (const listener of hiredListeners) {
        await listener(applicationId, hiredBy).catch(logFailure('hired listener', applicationId))
      }
    },
  })
  const trialStore = new TrialStore(deps.pool, deps.vault)
  const callPlans = new CallPlans(deps.pool, trialStore)
  const calls = new CallsService({
    plans: callPlans,
    store: trialStore,
    gateway: deps.gateway,
    voice: deps.voice ?? null,
    now: context.now,
    onErased: async (session) => {
      await context.event(
        session.applicationId,
        null,
        'trial_erased',
        'A pessoa candidata apagou os dados da ligação simulada',
        { stage: session.stage },
      )
    },
  })
  const codingStore = new CodingStore(deps.pool, deps.vault)
  const coding = new CodingService({
    store: codingStore,
    trials: trialStore,
    gateway: deps.gateway,
    sandbox: deps.coding?.sandbox ?? null,
    network: deps.coding?.network ?? null,
    remoteMcp: deps.coding?.remoteMcp ?? false,
    agentSecret: deps.coding?.agentSecret ?? '',
    agents:
      deps.coding?.agents ??
      ((host, token, scope) => createAgentClient(host, token, fetch, replyLimits, scope)),
    baseUrl: deps.coding?.baseUrl ?? '',
    now: context.now,
    funnel: codingFunnel(context, funnel),
  })
  const challengeModels = new Map<string, string>()
  const conversation = new ConversationService(
    context,
    funnel,
    deps.trials ?? calls.provider(coding.provider(unavailableTrials)),
  )
  const codingInvites = new CodingInvites(context, codingStore, coding, conversation, funnel)
  if (mailboxes) conversation.readEmailFactsWith((externalId) => mailboxes.emailFacts(externalId))
  const prospects = new ProspectStore(deps.pool, deps.vault)
  const linkedInService = deps.linkedIn ? new LinkedInClient(deps.linkedIn, deps.fetch) : null
  const sourcing = deps.sourcing
    ? new SourcingService(
        context,
        prospects,
        {
          ...deps.sourcing,
          linkedIn: linkedInService
            ? { client: linkedInService, accounts: new LinkedInAccountStore(deps.pool) }
            : (deps.sourcing.linkedIn ?? null),
        },
        mailboxes,
      )
    : null
  const internal = new InternalMatchService(context, {
    store: new InternalMatchStore(deps.pool, deps.vault),
    sourcing,
  })
  const insiders = new InsiderService(context, new InsiderStore(deps.pool, deps.vault), () =>
    internal.currentSignals(),
  )
  const services: RecruitingServices = {
    context,
    openings: new OpeningsService(context, {
      onOpened: async (opening) => {
        if (sourcing?.searchesOnOpen) await sourcing.startFor(opening)
      },
    }),
    screening: new ScreeningService(context, {
      referrals: {
        resolve: (token, openingId) => referrals.resolve(token, openingId),
        link: (referralId, applicationId, stage) => referrals.link(referralId, applicationId, stage),
      },
      internal: {
        find: (application) => insiders.find(application),
        read: (row, opening, screening) => insiders.read(row, opening, screening),
      },
      onPassed: (loaded) => conversation.start(loaded),
      onApplied: async (openingId, applicant, applicationId) => {
        await sourcing?.claim(openingId, applicant, applicationId)
      },
    }),
    funnel,
    conversation,
    requests: new OpeningRequests(context),
  }
  const recordings = new InterviewRecordingStore(deps.pool, deps.vault)
  const interviewRecorder = deps.recorder
    ? new InterviewRecorder(context, {
        store: recordings,
        recorder: deps.recorder.client,
        objects: deps.recorder.objects,
        transcriber: deps.recorder.transcriber,
        fetch: deps.fetch,
        onRead: async (recording, reading) =>
          tellLeader(await readingNews(store, recording.applicationId, recording.stage, reading)),
      })
    : null
  const views = new RecruitingViews(
    services,
    store,
    deps.core,
    prospects,
    sourcing,
    { store: recordings, recorder: interviewRecorder },
    insiders,
  )
  const writingStore = new WritingAssessmentStore(deps.pool)
  const assessments = new AssessmentsService(context, writingStore)
  const writing = new WritingAssessmentsService(context, writingStore)
  const approvalDelivery = createApprovalDeliveryStore(deps.pool)
  let slackChannels: SlackChannelList | null = null
  let screening: Promise<number> | null = null
  const screenSoon = () => {
    if (screening) return
    screening = services.screening.screenPending().finally(() => {
      screening = null
    })
  }
  return {
    ...services,
    store,
    referrals,
    insiders,
    hires: createRecruitingHires({
      store,
      messenger,
      now: deps.now,
      emailFacts: mailboxes ? (externalId) => mailboxes.emailFacts(externalId) : undefined,
    }),
    personalMail:
      mailboxes && email
        ? {
            ready: (personId: string) => mailboxes.ready(personId),
            send: ({ from, ...message }: { from: string; to: string; subject: string; body: string }) =>
              email.send({ channel: 'email', senderId: from, ...message }),
          }
        : undefined,
    evidence: createRecruitingEvidence({ store, coding: codingStore }),
    interviewNotes: (viewer: Viewer, applicationId: string) => views.interviewNotes(viewer, applicationId),
    onHired(listener: (applicationId: string, hiredBy: string) => Promise<void>) {
      hiredListeners.push(listener)
    },
    onLeaderNews(listener: LeaderNewsListener) {
      leaderListeners.push(listener)
    },
    onReferralNews(listener: ReferralNewsListener) {
      referrals.onNews(listener)
    },
    startReferrals(intervalMs = 5 * 60_000) {
      let running = false
      const tick = () => {
        if (running) return
        running = true
        referrals
          .sweep()
          .catch(logFailure('referrals', 'sweep'))
          .finally(() => {
            running = false
          })
      }
      const timer = setInterval(tick, intervalMs)
      timer.unref()
      return () => clearInterval(timer)
    },
    openingsSource: createRecruitingOpeningsSource(store, deps.core),
    slackHandler: (baseUrl: string) => createOpeningSlackHandler({ services, views, baseUrl }),
    approvalSlack: ({
      channels,
      ...slack
    }: Omit<OpeningApprovalDeps, 'services' | 'core' | 'delivery'> & { channels?: SlackChannelList }) => {
      slackChannels = channels ?? null
      return new OpeningApprovalSlack({ ...slack, services, core: deps.core, delivery: approvalDelivery })
    },
    assessments,
    writing,
    routes: createRecruitingApi({
      services,
      store,
      core: deps.core,
      views,
      setup: new OpeningSetupService(context, store, views, writing),
      assessments,
      inclusion: new InclusionService(context),
      admissionOf: deps.admissionOf,
      codingTrialOf: (applicationId) => coding.trialOf(applicationId),
    })
      .route('/', sourcing ? createSourcingRoutes({ ctx: context, sourcing, prospects }) : new Hono())
      .route('/', createInternalRoutes(internal, insiders))
      .route('/mailbox', mailboxes?.routes() ?? unavailableMailboxRoutes())
      .route('/interviews', createInterviewRecordingRoutes(interviewRecorder))
      .route('/referrals', createReferralRoutes(referrals))
      .route('/mine', createLeaderOpeningRoutes(new LeaderOpenings(context, store, deps.core, views)))
      .route(
        '/sales-call',
        createTrialPeopleRoutes(
          calls,
          trialStore,
          () => readCallBoard(deps.pool, trialStore, context.now()),
          callPlans,
        ),
      )
      .route('/writing-assessments', createWritingAssessmentRoutes(writing))
      .route('/coding', createCodingPeopleRoutes(coding, codingStore, codingInvites))
      .route('/settings/message-approval', createMessageApprovalRoutes(messageApproval))
      .route(
        '/settings',
        createApprovalDeliveryRoutes({ store: approvalDelivery, channels: () => slackChannels }),
      ),
    publicRoutes: createPublicRecruitingApi({
      services,
      store,
      onApplied: deps.screenOnApply === false ? undefined : screenSoon,
    })
      .route('/trials', createTrialPublicRoutes(calls))
      .route('/referrals', createPublicReferralRoutes(referrals))
      .route('/opt-out', sourcing ? createOptOutRoutes(sourcing) : new Hono())
      .route(
        '/linkedin',
        sourcing && linkedInService ? createLinkedInHookRoutes(sourcing, linkedInService) : new Hono(),
      )
      .route('/coding', createCodingPublicRoutes(coding)),
    hookRoutes: new Hono()
      .route('/recruiting/voice', createTrialHookRoutes(calls))
      .route('/', createRecruitingHooks({ services, whatsapp: deps.whatsapp })),
    calls,
    coding,
    sandboxGateway: createSandboxGatewayRoutes({
      store: codingStore,
      upstream: deps.coding?.upstream ?? null,
      mcpServerOf: (session, name) => coding.remoteMcpServer(session, name),
      relayMcp: deps.coding?.relayMcp ?? relayMcpCall,
      openStream: deps.coding?.openStream,
      relayMessage: deps.coding?.relayMessage,
      now: context.now,
      fetch: deps.fetch,
      async modelOf(session) {
        if (session.model) return session.model
        const key = session.challengeId ?? 'free-practice'
        const known = challengeModels.get(key)
        if (known) return known
        const model = (await codingStore.challengeOf(session))?.model
        if (!model) throw new Error('the coding challenge is missing')
        challengeModels.set(key, model)
        return model
      },
    }),
    terminalRelay: (viewerOf?: ViewerOf) =>
      createTerminalRelay(coding, deps.coding?.baseUrl ?? 'http://localhost', viewerOf),
    startCoding(intervalMs = 10_000) {
      let checking = false
      const tick = () => {
        if (checking) return
        checking = true
        coding
          .poll()
          .catch(logFailure('coding', 'poll'))
          .finally(() => {
            checking = false
          })
      }
      const timer = setInterval(tick, intervalMs)
      timer.unref()
      return () => clearInterval(timer)
    },
    async readReplies(): Promise<number> {
      if (!mailboxes) return 0
      return mailboxes.readReplies(
        (applicationId, reply, thread) =>
          (thread.hired
            ? services.conversation.receiveHired(applicationId, { channel: 'email', ...reply })
            : services.conversation.receiveEmail(applicationId, reply)
          ).catch(logFailure('e-mail reply', reply.externalId)),
        new Date(),
        (applicationId, message, thread) =>
          services.conversation
            .recordPersonMessage(applicationId, { channel: 'email', ...message }, { hold: !thread.hired })
            .catch(logFailure('e-mail by a person', message.externalId)),
        (thread) =>
          thread.hired ? services.conversation.followsHired(thread.applicationId) : Promise.resolve(true),
      )
    },
    startReplies(intervalMs = 60_000) {
      let reading = false
      const tick = () => {
        if (reading) return
        reading = true
        this.readReplies()
          .catch(logFailure('e-mail replies', 'poll'))
          .finally(() => {
            reading = false
          })
      }
      tick()
      const timer = setInterval(tick, intervalMs)
      timer.unref()
      return () => clearInterval(timer)
    },
    startTrials(intervalMs = 5 * 60_000) {
      let checking = false
      const tick = () => {
        if (checking) return
        checking = true
        calls
          .poll()
          .then(() => calls.runTests())
          .then(() => services.conversation.trials.poll())
          .catch(logFailure('trials', 'poll'))
          .finally(() => {
            checking = false
          })
      }
      const timer = setInterval(tick, intervalMs)
      timer.unref()
      return () => clearInterval(timer)
    },
    sourcing,
    prospects,
    internal,
    interviewRecorder,
    startRecorder(intervalMs = 60_000) {
      if (!interviewRecorder) return () => {}
      let running = false
      const tick = () => {
        if (running) return
        running = true
        interviewRecorder
          .tick()
          .catch(logFailure('interview recorder', 'tick'))
          .finally(() => {
            running = false
          })
      }
      tick()
      const timer = setInterval(tick, intervalMs)
      timer.unref()
      return () => clearInterval(timer)
    },
    startInterviewTimes(intervalMs = 60_000) {
      let running = false
      const tick = () => {
        if (running) return
        running = true
        services.conversation
          .syncInterviewTimes()
          .catch(logFailure('interview times', 'sync'))
          .finally(() => {
            running = false
          })
      }
      tick()
      const timer = setInterval(tick, intervalMs)
      timer.unref()
      return () => clearInterval(timer)
    },
    startFeedback(intervalMs = 5_000) {
      let running = false
      const tick = () => {
        if (running) return
        running = true
        funnel
          .sendDueFeedback()
          .catch(logFailure('candidate feedback', 'tick'))
          .finally(() => {
            running = false
          })
      }
      tick()
      const timer = setInterval(tick, intervalMs)
      timer.unref()
      return () => clearInterval(timer)
    },
    startSourcing(intervalMs = 5 * 60_000) {
      if (!sourcing) return () => {}
      let running = false
      const tick = () => {
        if (running) return
        running = true
        sourcing
          .tick()
          .catch(logFailure('sourcing', 'tick'))
          .finally(() => {
            running = false
          })
      }
      const timer = setInterval(tick, intervalMs)
      timer.unref()
      return () => clearInterval(timer)
    },
    startInternal(intervalMs = 10 * 60_000) {
      let running = false
      const tick = () => {
        if (running) return
        running = true
        internal
          .tick()
          .catch(logFailure('internal match', 'tick'))
          .finally(() => {
            running = false
          })
      }
      const timer = setInterval(tick, intervalMs)
      timer.unref()
      return () => clearInterval(timer)
    },
    startRequests(intervalMs = 60_000) {
      let sweeping = false
      const tick = () => {
        if (sweeping) return
        sweeping = true
        services.requests
          .sweep()
          .catch(logFailure('opening requests', 'sweep'))
          .finally(() => {
            sweeping = false
          })
      }
      tick()
      const timer = setInterval(tick, intervalMs)
      timer.unref()
      return () => clearInterval(timer)
    },
    startScreening(intervalMs = 60_000) {
      const tick = () => {
        screenSoon()
        assessments.checkSoon()
      }
      tick()
      const timer = setInterval(tick, intervalMs)
      timer.unref()
      return () => clearInterval(timer)
    },
  }
}

export type RecruitingModule = ReturnType<typeof createRecruitingModule>
