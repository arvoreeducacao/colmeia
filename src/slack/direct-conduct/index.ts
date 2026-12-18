import type { AgentAction } from '../../agents/actions.js'
import type { ModelGateway } from '../../agents/gateway.js'
import { type CaseIndex, type ComplianceCases, sealCaseOnce } from '../../compliance/case.js'
import type { Person } from '../../core/types.js'
import { addDays, localDate, localTime } from '../../time/clock.js'
import { SlackApiError } from '../web-api.js'
import { createDirectReader, type DirectChannel, type DirectMessage, type DirectReader } from './client.js'
import { readConduct } from './conduct-reader.js'

export const DIRECT_CONDUCT_AGENT = 'slack_direct_conduct'
export const DIRECT_CONDUCT_SOURCE = 'slack_dm'

const READ_DAY = 'read_day'
const MAX_FAILED_RUNS = 3
const CHUNK_CHARACTERS = 60_000

export type DirectConductDeps = {
  connections: {
    listConnected(): Promise<{ personId: string; slackUserId: string; token: string }[]>
  }
  people: { getPerson(id: string): Promise<Pick<Person, 'workEmail' | 'status'> | undefined> }
  gateway: ModelGateway
  actions: {
    list(subjectRef: string, actions?: readonly string[]): Promise<AgentAction[]>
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
  timeZone?: string
  now?: () => Date
}

export type DirectConductRun =
  | { status: 'off' | 'already_read' | 'gave_up'; day: string }
  | {
      status: 'read' | 'failed'
      day: string
      conversations: number
      read: number
      cases: number
      failed: number
    }

type Member = { email: string; token: string }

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

  async runOnce(): Promise<DirectConductRun> {
    const compliance = this.deps.compliance
    const day = addDays(localDate(this.now(), this.timeZone), -1)
    if (!compliance) return { status: 'off', day }
    const subjectRef = `slack_direct_day:${day}`
    const history = await this.deps.actions.list(subjectRef)
    if (history.some((entry) => entry.action === READ_DAY && !entry.error))
      return { status: 'already_read', day }
    if (history.filter((entry) => entry.error).length >= MAX_FAILED_RUNS) return { status: 'gave_up', day }

    const members = await this.connectedMembers()
    const totals = { conversations: 0, read: 0, cases: 0, failed: 0 }
    const seen = new Set<string>()
    const window = dayWindow(day, this.timeZone)
    for (const [userId, member] of members) {
      let channels: DirectChannel[]
      try {
        channels = await this.reader.channels(member.token)
      } catch (error) {
        totals.failed += 1
        this.logFailure('listing', error)
        continue
      }
      for (const channel of channels) {
        if (seen.has(channel.id)) continue
        try {
          const ids = await this.memberIds(member.token, userId, channel)
          if (ids.length < 2 || !ids.every((id) => members.has(id))) {
            seen.add(channel.id)
            continue
          }
          seen.add(channel.id)
          totals.conversations += 1
          const messages = await this.reader.messages(member.token, channel.id, window.from, window.until)
          if (messages.length === 0) continue
          totals.read += 1
          const sealed = await this.readChannel(compliance, channel.id, day, ids, members, messages)
          if (sealed) totals.cases += 1
        } catch (error) {
          totals.failed += 1
          this.logFailure('reading', error)
        }
      }
    }
    await this.deps.actions.record({
      agent: DIRECT_CONDUCT_AGENT,
      action: READ_DAY,
      subjectRef,
      input: { day },
      output: totals,
      error: totals.failed > 0 ? `${totals.failed} conversations were not read` : null,
    })
    return { status: totals.failed > 0 ? 'failed' : 'read', day, ...totals }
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

  private async connectedMembers(): Promise<Map<string, Member>> {
    const members = new Map<string, Member>()
    for (const connection of await this.deps.connections.listConnected()) {
      const person = await this.deps.people.getPerson(connection.personId)
      if (!person || person.status === 'offboarded') continue
      const owner = await this.reader.whoami(connection.token)
      if (owner !== connection.slackUserId) continue
      members.set(connection.slackUserId, { email: person.workEmail.toLowerCase(), token: connection.token })
    }
    return members
  }

  private async memberIds(token: string, userId: string, channel: DirectChannel): Promise<string[]> {
    if (channel.kind === 'im') return [...new Set([userId, channel.user ?? userId])]
    return [...new Set(await this.reader.members(token, channel.id))]
  }

  private async readChannel(
    compliance: ComplianceCases,
    channelId: string,
    day: string,
    ids: readonly string[],
    members: Map<string, Member>,
    messages: readonly DirectMessage[],
  ): Promise<boolean> {
    const emails = ids.map((id) => members.get(id)?.email).filter((email): email is string => Boolean(email))
    const lines = messages.flatMap((message, number) => {
      const author = members.get(message.user)
      if (!author) return []
      const text = decode(message.text).replace(/<@([A-Z0-9]+)(?:\|[^>]*)?>/g, (_, id: string) => {
        const mentioned = members.get(id)
        return mentioned ? `@${mentioned.email}` : '@someone'
      })
      const time = localTime(new Date(Number(message.ts) * 1000), this.timeZone)
      return [{ number, at: Math.floor(Number(message.ts)), text: `${time} ${author.email}: ${text}` }]
    })
    if (lines.length === 0) return false
    const flagged = new Set<number>()
    for (const chunk of chunked(lines)) {
      const found = await readConduct(this.deps.gateway, {
        participants: emails,
        lines: chunk.map((line) => ({ number: line.number, text: line.text })),
      })
      for (const number of found) flagged.add(number)
    }
    if (flagged.size === 0) return false
    return sealCaseOnce(compliance, this.deps.index, {
      source: DIRECT_CONDUCT_SOURCE,
      externalId: `${channelId}:${day}`,
      heldOn: day,
      participants: emails,
      conduct: [...new Set(lines.filter((line) => flagged.has(line.number)).map((line) => line.at))].sort(
        (a, b) => a - b,
      ),
      transcript: lines.map((line) => line.text).join('\n'),
    })
  }

  private logFailure(step: string, error: unknown) {
    const reason =
      error instanceof SlackApiError ? error.code : error instanceof Error ? error.name : 'unknown'
    console.error(`slack direct conduct ${step} failed: ${reason}`)
  }
}
