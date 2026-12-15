import { AgentActionLog } from '../agents/actions.js'
import type { ModelGateway } from '../agents/gateway.js'
import type { CoreStore } from '../core/store.js'
import type { Pool } from '../db/pool.js'
import { FlowStore } from '../flows/store.js'
import type { FieldVault } from '../security/vault.js'
import { AssessmentsService } from './assessments.js'
import { InclusionService } from './inclusion.js'
import { createPublicRecruitingApi, createRecruitingApi, createRecruitingHooks } from './api.js'
import type { WhatsAppConfig } from './channels/whatsapp.js'
import { logFailure, RecruitingContext } from './context.js'
import { ConversationService } from './conversation.js'
import { FunnelService } from './funnel.js'
import { type MailboxConfig, Mailboxes, unavailableMailboxRoutes } from './mailboxes.js'
import { OpeningsService } from './openings.js'
import { createRecruitingOpeningsSource } from './openings-source.js'
import { type Calendar, type CandidateMessenger, type TrialProvider, TrialUnavailableError } from './ports.js'
import { ScreeningService } from './screening.js'
import { createOpeningSlackHandler } from './slack.js'
import type { RecruitingServices } from './services.js'
import { OpeningSetupService } from './setup.js'
import { RecruitingStore } from './store.js'
import { RecruitingViews } from './views.js'

export type RecruitingModuleDeps = {
  pool: Pool
  core: CoreStore
  vault: FieldVault
  gateway: ModelGateway
  messenger: CandidateMessenger
  calendar: Calendar
  trials?: TrialProvider
  now?: () => Date
  screenOnApply?: boolean
  whatsapp?: WhatsAppConfig
  mailbox?: MailboxConfig
  fetch?: typeof fetch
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
  const context = new RecruitingContext({
    core: deps.core,
    store,
    flows: new FlowStore(deps.pool),
    gateway: deps.gateway,
    actions: new AgentActionLog(deps.pool),
    messenger,
    calendar: deps.calendar,
    now: deps.now,
  })
  const funnel = new FunnelService(context, {
    onRestored: (loaded) => conversation.start(loaded),
    onMoved: (loaded) => conversation.entered(loaded),
  })
  const conversation = new ConversationService(context, funnel, deps.trials ?? unavailableTrials)
  const services: RecruitingServices = {
    context,
    openings: new OpeningsService(context),
    screening: new ScreeningService(context, { onPassed: (loaded) => conversation.start(loaded) }),
    funnel,
    conversation,
  }
  const views = new RecruitingViews(services, store, deps.core)
  const assessments = new AssessmentsService(context)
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
    openingsSource: createRecruitingOpeningsSource(store, deps.core),
    slackHandler: (baseUrl: string) => createOpeningSlackHandler({ services, views, baseUrl }),
    assessments,
    routes: createRecruitingApi({
      services,
      store,
      core: deps.core,
      views,
      setup: new OpeningSetupService(context, store, views),
      assessments,
      inclusion: new InclusionService(context),
    }).route('/mailbox', mailboxes?.routes() ?? unavailableMailboxRoutes()),
    publicRoutes: createPublicRecruitingApi({
      services,
      store,
      onApplied: deps.screenOnApply === false ? undefined : screenSoon,
    }),
    hookRoutes: createRecruitingHooks({ services, whatsapp: deps.whatsapp }),
    async readReplies(): Promise<number> {
      if (!mailboxes) return 0
      return mailboxes.readReplies(
        (applicationId, reply) =>
          services.conversation
            .receiveMessage(applicationId, { channel: 'email', ...reply })
            .catch(logFailure('e-mail reply', reply.externalId)),
        new Date(),
        (applicationId, message) =>
          services.conversation
            .recordPersonMessage(applicationId, { channel: 'email', ...message })
            .catch(logFailure('e-mail by a person', message.externalId)),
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
        services.conversation.trials
          .poll()
          .catch(logFailure('trials', 'poll'))
          .finally(() => {
            checking = false
          })
      }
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
