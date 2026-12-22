import { z } from 'zod'
import type { CoreStore } from '../core/store.js'
import type { Person, Viewer } from '../core/types.js'
import { localDate } from '../flows/engine.js'
import type { Launches } from '../launches/store.js'
import type { Reader } from '../security/audit.js'
import type { FieldVault, SealedRef } from '../security/vault.js'
import type { SlackDirect } from '../slack/web-api.js'
import { stableUuid } from './ids.js'
import type { CriterionResult } from './rubric.js'
import type { ConversationStore, FeedbackRow, HeardFeedbackRow } from './store.js'

export const REFUSED_KEPT_MS = 60 * 60 * 1000
const DIGEST_FROM_HOUR = 17
const DIGEST_UNTIL_HOUR = 20

export type FeedbackContent = {
  atSecond: number | null
  quote: string
  criteria: CriterionResult[]
  suggestion: string | null
  context?: boolean
  edited?: boolean
}

export function feedbackRef(conversationId: string, position: number, receiverId: string): SealedRef {
  return {
    subject: { kind: 'person', id: receiverId },
    field: 'conversation_feedback',
    tier: 'development',
    scope: `${conversationId}:${position}`,
  }
}

export async function openFeedbacks(
  vault: FieldVault,
  reader: Reader,
  rows: readonly FeedbackRow[],
): Promise<Map<string, FeedbackContent>> {
  const kept = rows.filter((row) => row.content !== '')
  const values = await vault.read(
    reader,
    kept.map((row) => ({
      ...feedbackRef(row.conversationId, row.position, row.receiverId),
      sealed: row.content,
    })),
  )
  const opened = new Map<string, FeedbackContent>()
  kept.forEach((row, index) => {
    const value = values[index]
    if (value) opened.set(row.id, JSON.parse(value) as FeedbackContent)
  })
  return opened
}

export async function confirmationOn(launches: Launches | undefined): Promise<boolean> {
  return launches ? (await launches.get('feedback_confirmation')).enabled : true
}

const firstName = (person: Pick<Person, 'name' | 'preferredName'>) =>
  person.preferredName ?? person.name.trim().split(/\s+/)[0] ?? person.name

export function feedbackEvent(
  row: Pick<FeedbackRow, 'conversationId' | 'position' | 'receiverId' | 'givenAt'>,
  giver: Pick<Person, 'name' | 'preferredName'>,
) {
  return {
    id: stableUuid(`feedback_given:${row.conversationId}:${row.position}`),
    personId: row.receiverId,
    type: 'feedback_given' as const,
    occurredAt: row.givenAt,
    source: 'conversations',
    tier: 'development' as const,
    summary: `Feedback de ${firstName(giver)}`,
    ref: `conversation:${row.conversationId}`,
  }
}

const joinNames = (names: readonly string[]) =>
  names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} e ${names.at(-1)}`

export const digestText = {
  one: (name: string, url: string) =>
    `*Você deu feedback para ${name}?*\nAchei 1 nas suas conversas. ${name} só recebe depois do seu ok: <${url}|ver na Colmeia>.`,
  many: (names: readonly string[], count: number, url: string) =>
    `*Você deu feedback para ${joinNames(names)}?*\nAchei ${count} nas suas conversas. Cada pessoa só recebe depois do seu ok: <${url}|ver os ${count} na Colmeia>.`,
}

export type HeardWhere = 'one_on_one' | 'meeting' | 'chat'

export type HeardFeedback = {
  id: string
  giverId: string
  receiverId: string
  givenAt: string
  where: HeardWhere
  conversationId: string | null
  text: string
  suggestion: string | null
}

export type HeardMine = {
  waiting: HeardFeedback[]
  received: HeardFeedback[]
  given: HeardFeedback[]
  team: HeardFeedback[]
}

export const heardDecisionSchema = z.object({
  choice: z.enum(['confirm', 'refuse', 'restore']),
  text: z.string().trim().min(1).max(2000).optional(),
})

export type HeardDecision = 'done' | 'not_found' | 'too_late'

export type HeardFeedbacksDeps = {
  store: Pick<
    ConversationStore,
    | 'heardFeedbacks'
    | 'heardFeedback'
    | 'decideFeedback'
    | 'eraseRefusedFeedbacks'
    | 'untoldFeedbacks'
    | 'claimFeedbackNotice'
    | 'releaseFeedbackNotice'
    | 'countConfirmedFeedbacks'
    | 'countWaitingFeedbacks'
  >
  core: Pick<CoreStore, 'listPeople' | 'getPerson'>
  vault: FieldVault
  launches?: Launches
  direct?: SlackDirect | null
  baseUrl?: string
  noticesTo?: NoticeAudience
  timeZone: string
  now?: () => Date
}

export type NoticeAudience = 'everyone' | ReadonlySet<string>

export function noticeAudienceOf(raw: string | undefined): NoticeAudience {
  const entries = (raw ?? '')
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean)
  return entries.includes('*') ? 'everyone' : new Set(entries)
}

const whereOf = (row: HeardFeedbackRow): HeardWhere =>
  row.channel === 'chat' ? 'chat' : row.kind === 'one_on_one' ? 'one_on_one' : 'meeting'

const reachable = (person: Person | undefined): person is Person =>
  person !== undefined && (person.status === 'active' || person.status === 'onboarding')

export class HeardFeedbacks {
  private readonly now: () => Date

  constructor(private readonly deps: HeardFeedbacksDeps) {
    this.now = deps.now ?? (() => new Date())
  }

  async mine(viewer: Viewer, receiverId?: string): Promise<HeardMine> {
    const reports = (await this.deps.core.listPeople())
      .filter((person) => person.leaderId === viewer.personId)
      .map((person) => person.id)
    const rows = (await this.deps.store.heardFeedbacks(viewer.personId, reports)).filter(
      (row) => receiverId === undefined || row.receiverId === receiverId,
    )
    const contents = await openFeedbacks(
      this.deps.vault,
      { personId: viewer.personId, purpose: 'feedback_page' },
      rows,
    )
    const view = (row: HeardFeedbackRow): HeardFeedback[] => {
      const content = contents.get(row.id)
      if (!content) return []
      return [
        {
          id: row.id,
          giverId: row.giverId,
          receiverId: row.receiverId,
          givenAt: row.givenAt,
          where: whereOf(row),
          conversationId: row.participantIds.includes(viewer.personId) ? row.conversationId : null,
          text: content.quote,
          suggestion: row.giverId === viewer.personId ? content.suggestion : null,
        },
      ]
    }
    const confirmed = rows.filter((row) => row.state === 'confirmed')
    return {
      waiting: rows.filter((row) => row.state === 'waiting' && row.giverId === viewer.personId).flatMap(view),
      received: confirmed.filter((row) => row.receiverId === viewer.personId).flatMap(view),
      given: confirmed.filter((row) => row.giverId === viewer.personId).flatMap(view),
      team: confirmed.filter((row) => reports.includes(row.receiverId)).flatMap(view),
    }
  }

  async decide(viewer: Viewer, id: string, raw: unknown): Promise<HeardDecision> {
    const { choice, text } = heardDecisionSchema.parse(raw)
    const row = await this.deps.store.heardFeedback(id)
    if (!row || row.giverId !== viewer.personId) return 'not_found'
    if (choice === 'restore')
      return (await this.deps.store.decideFeedback(id, 'refused', { state: 'waiting', decidedAt: null }))
        ? 'done'
        : 'too_late'
    if (choice === 'refuse')
      return (await this.deps.store.decideFeedback(id, 'waiting', {
        state: 'refused',
        decidedAt: this.now(),
      }))
        ? 'done'
        : 'too_late'
    if (row.state !== 'waiting') return 'too_late'
    const content = text === undefined ? undefined : await this.edited(viewer, row, text)
    if (
      !(await this.deps.store.decideFeedback(id, 'waiting', {
        state: 'confirmed',
        decidedAt: this.now(),
        ...(content === undefined ? {} : { content }),
      }))
    )
      return 'too_late'
    return 'done'
  }

  private async edited(viewer: Viewer, row: HeardFeedbackRow, text: string): Promise<string | undefined> {
    const opened = await openFeedbacks(
      this.deps.vault,
      { personId: viewer.personId, purpose: 'feedback_page' },
      [row],
    )
    const before = opened.get(row.id)
    if (!before || before.quote === text) return undefined
    const next: FeedbackContent = { ...before, quote: text, suggestion: null, edited: true }
    return this.deps.vault.seal(
      feedbackRef(row.conversationId, row.position, row.receiverId),
      JSON.stringify(next),
    )
  }

  waitingCount(viewer: Viewer): Promise<number> {
    return this.deps.store.countWaitingFeedbacks(viewer.personId)
  }

  recentCount(personId: string, since: string): Promise<number> {
    return this.deps.store.countConfirmedFeedbacks(personId, since)
  }

  eraseRefused(): Promise<number> {
    return this.deps.store.eraseRefusedFeedbacks(new Date(this.now().getTime() - REFUSED_KEPT_MS))
  }

  private digestOpen(): boolean {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: this.deps.timeZone,
      weekday: 'short',
      hour: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(this.now())
    const part = (type: string) => parts.find((item) => item.type === type)?.value ?? ''
    const hour = Number(part('hour'))
    return !['Sat', 'Sun'].includes(part('weekday')) && hour >= DIGEST_FROM_HOUR && hour < DIGEST_UNTIL_HOUR
  }

  async tellGivers(): Promise<number> {
    const { direct, baseUrl, noticesTo = new Set<string>() } = this.deps
    if (!direct || !baseUrl || !this.digestOpen()) return 0
    if (noticesTo !== 'everyone' && noticesTo.size === 0) return 0
    if (!(await confirmationOn(this.deps.launches))) return 0
    const today = localDate(this.now(), this.deps.timeZone)
    const waiting = await this.deps.store.untoldFeedbacks()
    let sent = 0
    for (const giver of waiting) {
      if (giver.lastToldAt && localDate(new Date(giver.lastToldAt), this.deps.timeZone) === today) continue
      const person = await this.deps.core.getPerson(giver.giverId)
      if (!reachable(person)) continue
      if (noticesTo !== 'everyone' && !noticesTo.has(person.workEmail.toLowerCase())) continue
      const claimed = await this.deps.store.claimFeedbackNotice(giver.giverId, this.now())
      if (claimed.length === 0) continue
      try {
        const receivers = await Promise.all(
          [...new Set(giver.receiverIds)].map((id) => this.deps.core.getPerson(id)),
        )
        const names = receivers.filter((item): item is Person => item !== undefined).map(firstName)
        const userId = await direct.userByEmail(person.workEmail.toLowerCase())
        if (!userId) continue
        const url = `${baseUrl.replace(/\/$/, '')}/me/feedback`
        const count = giver.receiverIds.length
        await direct.direct(userId, {
          text: count === 1 ? digestText.one(names[0] ?? '', url) : digestText.many(names, count, url),
        })
        sent++
      } catch (error) {
        await this.deps.store.releaseFeedbackNotice(claimed)
        console.error('feedback digest not sent', error instanceof Error ? error.message : error)
      }
    }
    return sent
  }
}
