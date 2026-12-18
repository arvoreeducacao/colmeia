import { AgentActionLog } from '../agents/actions.js'
import type { ModelGateway } from '../agents/gateway.js'
import { ComplianceStore } from '../compliance/store.js'
import type { ComplianceVault } from '../compliance/vault.js'
import type { CoreStore } from '../core/store.js'
import type { Pool } from '../db/pool.js'
import type { Launches } from '../launches/store.js'
import type { FieldVault } from '../security/vault.js'
import type { SlackDirect } from '../slack/web-api.js'
import type { AgendaSource } from './agenda.js'
import { createConversationHooks, createConversationsApi } from './api.js'
import { CalendarMeetingStore, type MeetingCalendar } from './calendar.js'
import { ConversationNotices, type NoticeRoles } from './notices.js'
import { CALENDAR_CACHE_MS, type ConversationsDeps, ConversationsService } from './service.js'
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

export type ConversationsModuleDeps = {
  pool: Pool
  core: CoreStore
  vault: FieldVault
  gateway: ModelGateway
  inboundToken?: string | null
  slack?: { direct: SlackDirect } | null
  roles?: NoticeRoles
  baseUrl?: string
  launches?: Launches
  calendar?: MeetingCalendar | null
  agenda?: AgendaSource
  compliance?: ComplianceVault | null
  caseKeys?: ConversationsDeps['caseKeys']
  conductCutoff?: Date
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
    compliance: deps.compliance ? { vault: deps.compliance, store: new ComplianceStore(deps.pool) } : null,
    caseKeys: deps.caseKeys,
    conductCutoff: deps.conductCutoff,
    keepAudio: deps.keepAudio,
    calendar: deps.calendar,
    now: deps.now,
    timeZone: deps.timeZone,
  })
  const notices =
    deps.slack && deps.roles && deps.baseUrl
      ? new ConversationNotices({
          store,
          service,
          core: deps.core,
          roles: deps.roles,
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
    notices,
    start: () => notices?.start(),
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
