import type { AgentAction } from '../../agents/actions.js'
import type { Person } from '../../core/types.js'
import { addDays, localDate, localTime } from '../../time/clock.js'
import { SlackApiError } from '../web-api.js'
import { createDirectReader, type DirectChannel, type DirectMessage, type DirectReader } from './client.js'

export const DIRECT_MESSAGES_AGENT = 'slack_direct_messages'
export const DIRECT_MESSAGES_SOURCE = 'slack_dm'

const EARLIER_AGENT = 'slack_direct_conduct'

const READ_DAY = 'read_day'
const MAX_FAILED_RUNS = 3
const CATCH_UP_DAYS = 7
const MISSED_ERROR = 'the day left the catch-up window without a read'
const CHAT_FEEDBACK_CHARACTERS = 60_000

export type DirectDayLine = { conversation: string; user: string; text: string; ts: string }

export type DirectDayConversation = { id: string; participants: string[] }

export type DirectDay = { day: string; conversations: DirectDayConversation[]; lines: DirectDayLine[] }

export type DirectMessagesDeps = {
  connections: {
    listConnected(): Promise<{ personId: string; slackUserId: string; token: string }[]>
  }
  people: {
    getPerson(id: string): Promise<Pick<Person, 'workEmail' | 'status' | 'leaderId'> | undefined>
  }
  contacts?: { ingest(raw: unknown): Promise<unknown> }
  actions: {
    list(subjectRef: string, actions?: readonly string[]): Promise<AgentAction[]>
    done(agents: readonly string[], since: string): Promise<{ action: string; subjectRef: string }[]>
    record(entry: {
      agent: string
      action: string
      subjectRef: string
      input: unknown
      output: unknown
      error: string | null
    }): Promise<unknown>
  }
  reader?: DirectReader
  onDay?: (day: DirectDay) => Promise<void>
  timeZone?: string
  now?: () => Date
}

export type DirectMessagesRun =
  | { status: 'already_read' | 'gave_up' | 'missed'; day: string }
  | {
      status: 'read' | 'failed'
      day: string
      conversations: number
      read: number
      failed: number
    }

type Member = { email: string; token: string; personId: string; leaderId: string | null }

type Eligible = { id: string; token: string; ids: string[] }

type Survey = { members: Map<string, Member>; eligible: Eligible[]; failed: number }

const decode = (text: string) => text.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&')

function firstInstantOf(day: string, timeZone: string): number {
  const base = Date.parse(`${day}T00:00:00Z`)
  let low = base - 15 * 60 * 60 * 1000
  let high = base + 13 * 60 * 60 * 1000
  while (high - low > 60_000) {
    const middle = Math.floor((low + high) / 2 / 60_000) * 60_000
    if (localDate(new Date(middle), timeZone) >= day) high = middle
    else low = middle
  }
  return high
}

export function dayWindow(day: string, timeZone: string): { from: number; until: number } {
  return { from: firstInstantOf(day, timeZone), until: firstInstantOf(addDays(day, 1), timeZone) }
}

export class DirectMessages {
  private readonly reader: DirectReader
  private readonly timeZone: string
  private readonly now: () => Date
  private timer: ReturnType<typeof setInterval> | null = null
  private running = false

  constructor(private readonly deps: DirectMessagesDeps) {
    this.reader = deps.reader ?? createDirectReader()
    this.timeZone = deps.timeZone ?? 'America/Sao_Paulo'
    this.now = deps.now ?? (() => new Date())
  }

  async runOnce(): Promise<DirectMessagesRun[]> {
    const today = localDate(this.now(), this.timeZone)
    const days = Array.from({ length: CATCH_UP_DAYS }, (_, index) => addDays(today, index - CATCH_UP_DAYS))
    const runs: DirectMessagesRun[] = []
    const missed = await this.flagMissed(addDays(today, -CATCH_UP_DAYS - 1))
    if (missed) runs.push(missed)
    const pending: string[] = []
    for (const day of days) {
      const history = await this.deps.actions.list(this.subjectOf(day))
      if (history.some((entry) => entry.action === READ_DAY && !entry.error))
        runs.push({ status: 'already_read', day })
      else if (history.filter((entry) => entry.error).length >= MAX_FAILED_RUNS)
        runs.push({ status: 'gave_up', day })
      else pending.push(day)
    }
    if (pending.length === 0) return runs
    const survey = await this.survey()
    for (const day of pending) runs.push(await this.readDay(survey, day))
    return runs
  }

  start(intervalMs = 60 * 60_000): () => void {
    if (!this.timer) {
      const tick = () => {
        if (this.running) return
        this.running = true
        this.runOnce()
          .catch((error: unknown) => this.logFailure('run', error))
          .finally(() => {
            this.running = false
          })
      }
      this.timer = setInterval(tick, intervalMs)
      this.timer.unref()
      tick()
    }
    return () => {
      if (this.timer) clearInterval(this.timer)
      this.timer = null
    }
  }

  private subjectOf(day: string) {
    return `slack_direct_day:${day}`
  }

  private async flagMissed(day: string): Promise<DirectMessagesRun | null> {
    const subjectRef = this.subjectOf(day)
    const history = await this.deps.actions.list(subjectRef)
    if (history.some((entry) => entry.action === READ_DAY && (!entry.error || entry.error === MISSED_ERROR)))
      return null
    const since = new Date(this.now().getTime() - 60 * 24 * 60 * 60 * 1000).toISOString()
    const earlier = (await this.deps.actions.done([DIRECT_MESSAGES_AGENT, EARLIER_AGENT], since)).some(
      (entry) => entry.action === READ_DAY && entry.subjectRef < subjectRef,
    )
    if (!earlier) return null
    await this.deps.actions.record({
      agent: DIRECT_MESSAGES_AGENT,
      action: READ_DAY,
      subjectRef,
      input: { day },
      output: { conversations: 0, read: 0, failed: 0 },
      error: MISSED_ERROR,
    })
    return { status: 'missed', day }
  }

  private async survey(): Promise<Survey> {
    const members = await this.connectedMembers()
    const eligible: Eligible[] = []
    const seen = new Set<string>()
    let failed = 0
    for (const [userId, member] of members) {
      let channels: DirectChannel[]
      try {
        channels = await this.reader.channels(member.token)
      } catch (error) {
        failed += 1
        this.logFailure('listing', error)
        continue
      }
      for (const channel of channels) {
        if (seen.has(channel.id)) continue
        try {
          const ids = await this.memberIds(member.token, userId, channel)
          seen.add(channel.id)
          if (ids.length >= 2 && ids.every((id) => members.has(id)))
            eligible.push({ id: channel.id, token: member.token, ids })
        } catch (error) {
          failed += 1
          this.logFailure('membership', error)
        }
      }
    }
    return { members, eligible, failed }
  }

  private async readDay(survey: Survey, day: string): Promise<DirectMessagesRun> {
    const totals = { conversations: survey.eligible.length, read: 0, failed: survey.failed }
    const window = dayWindow(day, this.timeZone)
    const lines: DirectDayLine[] = []
    const conversations: DirectDayConversation[] = []
    for (const channel of survey.eligible) {
      try {
        const messages = await this.reader.messages(channel.token, channel.id, window.from, window.until)
        if (messages.length === 0) continue
        conversations.push({ id: channel.id, participants: [...channel.ids] })
        for (const message of messages)
          if (!message.earlier && survey.members.has(message.user))
            lines.push({
              conversation: channel.id,
              user: message.user,
              text: decode(message.text),
              ts: message.ts,
            })
        totals.read += 1
        await this.recordContact(channel.id, day, channel.ids, survey.members, messages)
      } catch (error) {
        totals.failed += 1
        this.logFailure('reading', error)
      }
    }
    await this.deps.actions.record({
      agent: DIRECT_MESSAGES_AGENT,
      action: READ_DAY,
      subjectRef: this.subjectOf(day),
      input: { day },
      output: totals,
      error: totals.failed > 0 ? `${totals.failed} conversations were not read` : null,
    })
    if (totals.failed === 0 && this.deps.onDay) {
      try {
        await this.deps.onDay({ day, conversations, lines })
      } catch (error) {
        this.logFailure('day hook', error)
      }
    }
    lines.length = 0
    return { status: totals.failed > 0 ? 'failed' : 'read', day, ...totals }
  }

  private async connectedMembers(): Promise<Map<string, Member>> {
    const members = new Map<string, Member>()
    for (const connection of await this.deps.connections.listConnected()) {
      const person = await this.deps.people.getPerson(connection.personId)
      if (!person || person.status === 'offboarded') continue
      const owner = await this.reader.whoami(connection.token)
      if (owner !== connection.slackUserId) continue
      members.set(connection.slackUserId, {
        email: person.workEmail.toLowerCase(),
        token: connection.token,
        personId: connection.personId,
        leaderId: person.leaderId ?? null,
      })
    }
    return members
  }

  private async memberIds(token: string, userId: string, channel: DirectChannel): Promise<string[]> {
    if (channel.kind === 'im') return [...new Set([userId, channel.user ?? userId])]
    return [...new Set(await this.reader.members(token, channel.id))]
  }

  private transcriptOf(members: Map<string, Member>, messages: readonly DirectMessage[]): string {
    return messages
      .flatMap((message) => {
        const author = members.get(message.user)
        if (!author) return []
        const text = decode(message.text).replace(/<@([A-Z0-9]+)(?:\|[^>]*)?>/g, (_, id: string) => {
          const mentioned = members.get(id)
          return mentioned ? `@${mentioned.email}` : '@someone'
        })
        const time = localTime(new Date(Number(message.ts) * 1000), this.timeZone)
        return [`${time} ${author.email}: ${text}`]
      })
      .join('\n')
      .slice(0, CHAT_FEEDBACK_CHARACTERS)
  }

  private async recordContact(
    channelId: string,
    day: string,
    ids: readonly string[],
    members: Map<string, Member>,
    messages: readonly DirectMessage[],
  ) {
    const contacts = this.deps.contacts
    if (!contacts || ids.length !== 2) return
    const [a, b] = ids.map((id) => members.get(id))
    if (!a || !b || (a.leaderId !== b.personId && b.leaderId !== a.personId)) return
    const own = messages.filter((message) => !message.earlier)
    if (!ids.every((id) => own.some((message) => message.user === id))) return
    const last = Math.max(...own.map((message) => Number(message.ts)))
    const transcript = this.transcriptOf(members, own)
    await contacts.ingest({
      source: DIRECT_MESSAGES_SOURCE,
      externalId: `${channelId}:${day}`,
      channel: 'chat',
      startedAt: new Date(last * 1000).toISOString(),
      participants: [a.email, b.email],
      ...(transcript ? { transcript } : {}),
    })
  }

  private logFailure(step: string, error: unknown) {
    const reason =
      error instanceof SlackApiError ? error.code : error instanceof Error ? error.name : 'unknown'
    console.error(`slack direct messages ${step} failed: ${reason}`)
  }
}
