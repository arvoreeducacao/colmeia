import { AgentActionLog } from '../agents/actions.js'
import type { ModelGateway } from '../agents/gateway.js'
import type { CoreStore } from '../core/store.js'
import type { Pool } from '../db/pool.js'
import { FlowStore } from '../flows/store.js'
import { createPublicRecruitingApi, createRecruitingApi, createRecruitingHooks } from './api.js'
import type { InboundEmail } from './channels/gmail.js'
import type { WhatsAppConfig } from './channels/whatsapp.js'
import { logFailure, RecruitingContext } from './context.js'
import { ConversationService } from './conversation.js'
import { FunnelService } from './funnel.js'
import { OpeningsService } from './openings.js'
import { createRecruitingOpeningsSource } from './openings-source.js'
import type { Calendar, CandidateMessenger } from './ports.js'
import { ScreeningService } from './screening.js'
import type { RecruitingServices } from './services.js'
import { RecruitingStore } from './store.js'
import { RecruitingViews } from './views.js'

export type RecruitingModuleDeps = {
  pool: Pool
  core: CoreStore
  gateway: ModelGateway
  messenger: CandidateMessenger
  calendar: Calendar
  now?: () => Date
  screenOnApply?: boolean
  whatsapp?: WhatsAppConfig
  inbox?: EmailInbox
}

export type EmailInbox = {
  unread(): Promise<InboundEmail[]>
  markRead(id: string): Promise<void>
}

export function createRecruitingModule(deps: RecruitingModuleDeps) {
  const store = new RecruitingStore(deps.pool)
  const context = new RecruitingContext({
    core: deps.core,
    store,
    flows: new FlowStore(deps.pool),
    gateway: deps.gateway,
    actions: new AgentActionLog(deps.pool),
    messenger: deps.messenger,
    calendar: deps.calendar,
    now: deps.now,
  })
  const funnel = new FunnelService(context, { onRestored: (loaded) => conversation.start(loaded) })
  const conversation = new ConversationService(context, funnel)
  const services: RecruitingServices = {
    context,
    openings: new OpeningsService(context),
    screening: new ScreeningService(context, { onPassed: (loaded) => conversation.start(loaded) }),
    funnel,
    conversation,
  }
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
    routes: createRecruitingApi({
      services,
      store,
      core: deps.core,
      views: new RecruitingViews(services, store, deps.core),
    }),
    publicRoutes: createPublicRecruitingApi({
      services,
      store,
      onApplied: deps.screenOnApply === false ? undefined : screenSoon,
    }),
    hookRoutes: createRecruitingHooks({ services, whatsapp: deps.whatsapp }),
    async readInbox(): Promise<number> {
      if (!deps.inbox) return 0
      let handled = 0
      for (const email of await deps.inbox.unread()) {
        const applicationId = await services.conversation
          .receiveFromCandidate({
            channel: 'email',
            from: email.from,
            body: email.text,
            externalId: email.id,
          })
          .catch(logFailure('e-mail inbound', email.id))
        if (applicationId) handled++
        await deps.inbox.markRead(email.id)
      }
      return handled
    },
    startInbox(intervalMs = 60_000) {
      let reading = false
      const tick = () => {
        if (reading) return
        reading = true
        this.readInbox()
          .catch(logFailure('e-mail inbox', 'poll'))
          .finally(() => {
            reading = false
          })
      }
      tick()
      const timer = setInterval(tick, intervalMs)
      timer.unref()
      return () => clearInterval(timer)
    },
    startScreening(intervalMs = 60_000) {
      screenSoon()
      const timer = setInterval(screenSoon, intervalMs)
      timer.unref()
      return () => clearInterval(timer)
    },
  }
}

export type RecruitingModule = ReturnType<typeof createRecruitingModule>
