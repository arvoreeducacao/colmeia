import type { AgentAction } from '../../agents/actions.js'
import type { ModelGateway } from '../../agents/gateway.js'
import {
  type CaseIndex,
  type ComplianceCases,
  caseKey,
  replaceCase,
  sealCaseOnce,
} from '../../compliance/case.js'
import type { ComplianceEvidence } from '../../compliance/vault.js'
import { CONDUCT_JUDGE_VERSION, type ConductFinding, judgeConduct } from '../../conduct/judge.js'
import type { Person } from '../../core/types.js'
import { addDays, localDate, localTime } from '../../time/clock.js'
import { SlackApiError } from '../web-api.js'
import { createDirectReader, type DirectChannel, type DirectMessage, type DirectReader } from './client.js'

export const DIRECT_CONDUCT_AGENT = 'slack_direct_conduct'
export const DIRECT_CONDUCT_SOURCE = 'slack_dm'

const READ_DAY = 'read_day'
const REJUDGE = 'rejudge_flagged'
const REJUDGE_DAYS = 90
const MAX_FAILED_RUNS = 3
const CATCH_UP_DAYS = 7
const MISSED_ERROR = 'the day left the catch-up window without a read'
const EARLIER_DAY = '[earlier day]'
const CHUNK_CHARACTERS = 60_000

export type DirectDayLine = { conversation: string; user: string; text: string; ts: string }

export type DirectDayConversation = { id: string; participants: string[] }

export type DirectDay = { day: string; conversations: DirectDayConversation[]; lines: DirectDayLine[] }

export type DirectConductDeps = {
  connections: {
    listConnected(): Promise<{ personId: string; slackUserId: string; token: string }[]>
  }
  people: {
    getPerson(id: string): Promise<Pick<Person, 'workEmail' | 'status' | 'leaderId'> | undefined>
  }
  contacts?: { ingest(raw: unknown): Promise<unknown> }
  gateway: ModelGateway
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
  compliance: ComplianceCases | null
  index: CaseIndex
  reader?: DirectReader
  onDay?: (day: DirectDay) => Promise<void>
  timeZone?: string
  now?: () => Date
}

export type DirectConductRun =
  | { status: 'off' | 'already_read' | 'gave_up' | 'missed'; day: string }
  | {
      status: 'read' | 'failed'
      day: string
      conversations: number
      read: number
      cases: number
      failed: number
    }

type Member = { email: string; token: string; personId: string; leaderId: string | null }

type Eligible = { id: string; token: string; ids: string[] }

type ChannelLine = { number: number; at: number; context: boolean; text: string }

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

function chunked<T extends { text: string }>(lines: readonly T[]): T[][] {
  const chunks: T[][] = []
  let current: T[] = []
  let size = 0
  for (const line of lines) {
    if (current.length > 0 && size + line.text.length > CHUNK_CHARACTERS) {
      chunks.push(current)
      current = []
      size = 0
    }
    current.push(line)
    size += line.text.length + 8
  }
  if (current.length > 0) chunks.push(current)
  return chunks
}

export class DirectConduct {
  private readonly reader: DirectReader
  private readonly timeZone: string
  private readonly now: () => Date
  private timer: ReturnType<typeof setInterval> | null = null
  private running = false

  constructor(private readonly deps: DirectConductDeps) {
    this.reader = deps.reader ?? createDirectReader()
    this.timeZone = deps.timeZone ?? 'America/Sao_Paulo'
    this.now = deps.now ?? (() => new Date())
  }

  async runOnce(): Promise<DirectConductRun[]> {
    const compliance = this.deps.compliance
    const today = localDate(this.now(), this.timeZone)
    const days = Array.from({ length: CATCH_UP_DAYS }, (_, index) => addDays(today, index - CATCH_UP_DAYS))
    if (!compliance) return [{ status: 'off', day: addDays(today, -1) }]
    const runs: DirectConductRun[] = []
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
    const rejudging = await this.rejudgePending()
    if (pending.length === 0 && !rejudging) return runs
    const survey = await this.survey()
    for (const day of pending) runs.push(await this.readDay(compliance, survey, day))
    if (rejudging) await this.rejudgeFlagged(compliance, survey, today)
    return runs
  }

  private async readWithCurrentJudge(day: string): Promise<boolean> {
    const history = await this.deps.actions.list(this.subjectOf(day), [READ_DAY])
    return history.some((entry) => {
      const output = entry.output as { judge?: number } | null
      return !entry.error && (output?.judge ?? 0) >= CONDUCT_JUDGE_VERSION
    })
  }

  private rejudgeRef() {
    return `slack_direct_rejudge:${CONDUCT_JUDGE_VERSION}`
  }

  private async rejudgePending(): Promise<boolean> {
    const history = await this.deps.actions.list(this.rejudgeRef(), [REJUDGE])
    if (history.some((entry) => !entry.error)) return false
    return history.filter((entry) => entry.error).length < MAX_FAILED_RUNS
  }

  private async rejudgeFlagged(compliance: ComplianceCases, survey: Survey, today: string): Promise<void> {
    const totals = { rejudged: 0, kept: 0, discarded: 0, unreadable: 0, failed: survey.failed }
    for (let back = 1; back <= REJUDGE_DAYS; back++) {
      const day = addDays(today, -back)
      if (await this.readWithCurrentJudge(day)) continue
      const window = dayWindow(day, this.timeZone)
      for (const channel of survey.eligible) {
        const key = caseKey(this.deps.index, DIRECT_CONDUCT_SOURCE, `${channel.id}:${day}`)
        if (!(await compliance.store.has(key))) continue
        try {
          const messages = await this.reader.messages(channel.token, channel.id, window.from, window.until)
          const lines = this.linesOf(survey.members, messages)
          if (!lines.some((line) => !line.context)) {
            totals.unreadable += 1
            continue
          }
          const emails = this.emailsOf(channel.ids, survey.members)
          const findings = await this.judgeLines(emails, lines)
          totals.rejudged += 1
          if (findings.length > 0) {
            await replaceCase(
              compliance,
              this.deps.index,
              this.evidenceOf(channel.id, day, emails, lines, findings),
            )
            totals.kept += 1
          } else {
            await compliance.store.discard(key)
            totals.discarded += 1
          }
        } catch (error) {
          totals.failed += 1
          this.logFailure('rejudge', error)
        }
      }
    }
    await this.deps.actions.record({
      agent: DIRECT_CONDUCT_AGENT,
      action: REJUDGE,
      subjectRef: this.rejudgeRef(),
      input: { version: CONDUCT_JUDGE_VERSION },
      output: totals,
      error: totals.failed > 0 ? `${totals.failed} flagged days were not judged again` : null,
    })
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

  private async flagMissed(day: string): Promise<DirectConductRun | null> {
    const subjectRef = this.subjectOf(day)
    const history = await this.deps.actions.list(subjectRef)
    if (history.some((entry) => entry.action === READ_DAY && (!entry.error || entry.error === MISSED_ERROR)))
      return null
    const since = new Date(this.now().getTime() - 60 * 24 * 60 * 60 * 1000).toISOString()
    const earlier = (await this.deps.actions.done([DIRECT_CONDUCT_AGENT], since)).some(
      (entry) => entry.action === READ_DAY && entry.subjectRef < subjectRef,
    )
    if (!earlier) return null
    await this.deps.actions.record({
      agent: DIRECT_CONDUCT_AGENT,
      action: READ_DAY,
      subjectRef,
      input: { day },
      output: { conversations: 0, read: 0, cases: 0, failed: 0 },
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

  private async readDay(compliance: ComplianceCases, survey: Survey, day: string): Promise<DirectConductRun> {
    const totals = { conversations: survey.eligible.length, read: 0, cases: 0, failed: survey.failed }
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
        const sealed = await this.readChannel(
          compliance,
          channel.id,
          day,
          channel.ids,
          survey.members,
          messages,
        )
        if (sealed) totals.cases += 1
        await this.recordContact(channel.id, day, channel.ids, survey.members, messages)
      } catch (error) {
        totals.failed += 1
        this.logFailure('reading', error)
      }
    }
    await this.deps.actions.record({
      agent: DIRECT_CONDUCT_AGENT,
      action: READ_DAY,
      subjectRef: this.subjectOf(day),
      input: { day },
      output: { ...totals, judge: CONDUCT_JUDGE_VERSION },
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

  private emailsOf(ids: readonly string[], members: Map<string, Member>): string[] {
    return ids.map((id) => members.get(id)?.email).filter((email): email is string => Boolean(email))
  }

  private linesOf(members: Map<string, Member>, messages: readonly DirectMessage[]): ChannelLine[] {
    return messages.flatMap((message, number) => {
      const author = members.get(message.user)
      if (!author) return []
      const text = decode(message.text).replace(/<@([A-Z0-9]+)(?:\|[^>]*)?>/g, (_, id: string) => {
        const mentioned = members.get(id)
        return mentioned ? `@${mentioned.email}` : '@someone'
      })
      const time = localTime(new Date(Number(message.ts) * 1000), this.timeZone)
      const marker = message.earlier ? `${EARLIER_DAY} ` : ''
      return [
        {
          number,
          at: Math.floor(Number(message.ts)),
          context: message.earlier === true,
          text: `${marker}${time} ${author.email}: ${text}`,
        },
      ]
    })
  }

  private async judgeLines(
    emails: readonly string[],
    lines: readonly ChannelLine[],
  ): Promise<ConductFinding[]> {
    const found: ConductFinding[] = []
    for (const chunk of chunked(lines)) {
      const own = new Map(chunk.filter((line) => !line.context).map((line) => [line.number, line]))
      if (own.size === 0) continue
      const findings = await judgeConduct(this.deps.gateway, {
        setting: 'direct',
        participants: emails.map((email) => ({ email })),
        transcript: chunk.map((line) => `[${line.number}] ${line.text}`).join('\n'),
        validAt: (at) => own.has(at),
      })
      for (const finding of findings) found.push({ ...finding, at: own.get(finding.at)?.at ?? 0 })
    }
    return found
  }

  private evidenceOf(
    channelId: string,
    day: string,
    emails: readonly string[],
    lines: readonly ChannelLine[],
    findings: readonly ConductFinding[],
  ): ComplianceEvidence {
    return {
      source: DIRECT_CONDUCT_SOURCE,
      externalId: `${channelId}:${day}`,
      heldOn: day,
      participants: [...emails],
      conduct: [...new Set(findings.map((finding) => finding.at))].sort((a, b) => a - b),
      findings: findings.map((finding) => ({ ...finding })),
      transcript: lines.map((line) => line.text).join('\n'),
    }
  }

  private async readChannel(
    compliance: ComplianceCases,
    channelId: string,
    day: string,
    ids: readonly string[],
    members: Map<string, Member>,
    messages: readonly DirectMessage[],
  ): Promise<boolean> {
    const emails = this.emailsOf(ids, members)
    const lines = this.linesOf(members, messages)
    if (!lines.some((line) => !line.context)) return false
    const findings = await this.judgeLines(emails, lines)
    if (findings.length === 0) return false
    const sealed = await sealCaseOnce(
      compliance,
      this.deps.index,
      this.evidenceOf(channelId, day, emails, lines, findings),
    )
    return sealed !== null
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
    await contacts.ingest({
      source: DIRECT_CONDUCT_SOURCE,
      externalId: `${channelId}:${day}`,
      channel: 'chat',
      startedAt: new Date(last * 1000).toISOString(),
      participants: [a.email, b.email],
    })
  }

  private logFailure(step: string, error: unknown) {
    const reason =
      error instanceof SlackApiError ? error.code : error instanceof Error ? error.name : 'unknown'
    console.error(`slack direct conduct ${step} failed: ${reason}`)
  }
}
