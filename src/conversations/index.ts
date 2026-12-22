import { AgentActionLog } from '../agents/actions.js'
import type { ModelGateway } from '../agents/gateway.js'
import type { ComplianceStore } from '../compliance/store.js'
import type { CoreStore } from '../core/store.js'
import type { Pool } from '../db/pool.js'
import type { Launches } from '../launches/store.js'
import type { FieldVault } from '../security/vault.js'
import type { SlackDirect } from '../slack/web-api.js'
import type { AgendaSource } from './agenda.js'
import { createConversationHooks, createConversationsApi } from './api.js'
import { CalendarMeetingStore, type MeetingCalendar } from './calendar.js'
import { HeardFeedbacks } from './feedbacks.js'
import { ConversationNotices } from './notices.js'
import { CALENDAR_CACHE_MS, ConversationsService } from './service.js'
import { ConversationStore } from './store.js'

export const conversationsTokenVariable = 'CONVERSATIONS_INBOUND_TOKEN'

export function loadConversationsToken(env: NodeJS.ProcessEnv = process.env): string | null {
  const token = env[conversationsTokenVariable]?.trim() ?? ''
  if (!token) return null
  if (token.length < 32) throw new Error(`${conversationsTokenVariable} must have at least 32 characters`)
  return token
}

export const keepAudioVariable = 'COMPLIANCE_KEEP_AUDIO'

export function loadKeepAudio(env: NodeJS.ProcessEnv = process.env): boolean {
  return env[keepAudioVariable]?.trim().toLowerCase() === 'on'
}

const HEARD_TICK_MS = 10 * 60_000

export type ConversationsModuleDeps = {
  pool: Pool
  core: CoreStore
  vault: FieldVault
  gateway: ModelGateway
  inboundToken?: string | null
  slack?: { direct: SlackDirect } | null
  baseUrl?: string
  launches?: Launches
  calendar?: MeetingCalendar | null
  agenda?: AgendaSource
  cases?: Pick<ComplianceStore, 'has'> | null
  keepAudio?: boolean
  now?: () => Date
  timeZone?: string
}

export function createConversationsModule(deps: ConversationsModuleDeps) {
  const store = new ConversationStore(deps.pool)
  const service = new ConversationsService({
    store,
    core: deps.core,
    vault: deps.vault,
    gateway: deps.gateway,
    actions: new AgentActionLog(deps.pool),
    cases: deps.cases,
    keepAudio: deps.keepAudio,
    calendar: deps.calendar,
    launches: deps.launches,
    now: deps.now,
    timeZone: deps.timeZone,
  })
  const heard = new HeardFeedbacks({
    store,
    core: deps.core,
    vault: deps.vault,
    launches: deps.launches,
    direct: deps.slack?.direct,
    baseUrl: deps.baseUrl,
    timeZone: service.timeZone,
    now: deps.now,
  })
  const notices =
    deps.slack && deps.baseUrl
      ? new ConversationNotices({
          store,
          service,
          core: deps.core,
          direct: deps.slack.direct,
          baseUrl: deps.baseUrl,
          timeZone: service.timeZone,
          launches: deps.launches,
          calendar: deps.calendar
            ? { source: deps.calendar, meetings: new CalendarMeetingStore(deps.pool) }
            : null,
          agenda: deps.agenda,
          now: deps.now,
        })
      : null
  return {
    store,
    service,
    heard,
    notices,
    start: () => {
      const tick = () =>
        Promise.all([heard.tellGivers(), heard.eraseRefused()]).catch((error: unknown) =>
          console.error('heard feedback tick failed', error instanceof Error ? error.message : error),
        )
      setInterval(() => void tick(), HEARD_TICK_MS).unref()
      notices?.start()
    },
    keepCalendarsWarm: (every = CALENDAR_CACHE_MS / 2): Promise<void> => {
      const warm = () =>
        service.warmCalendars().catch((error: unknown) => {
          console.error(
            `leader calendars not warmed: ${error instanceof Error ? error.message : 'unknown error'}`,
          )
        })
      setInterval(() => void warm(), every).unref()
      return warm()
    },
    routes: createConversationsApi(service),
    hookRoutes: deps.inboundToken ? createConversationHooks(service, deps.inboundToken) : null,
    seedStarter: () => service.seedStarter(),
  }
}

export type ConversationsModule = ReturnType<typeof createConversationsModule>
