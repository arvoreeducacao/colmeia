import { createHash, randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { AgentActionLog } from '../agents/actions.js'
import { runAgentStep } from '../agents/actions.js'
import type { ModelGateway } from '../agents/gateway.js'
import { type CaseIndex, type ComplianceCases, sealCaseOnce } from '../compliance/case.js'
import type { ComplianceEvidence, EvidenceFinding } from '../compliance/vault.js'
import {
  CONDUCT_JUDGE_CUTOFF,
  CONDUCT_JUDGE_VERSION,
  type ConductFinding,
  heldAfterCutoff,
  judgeCall,
  meetingRange,
  sustainFindings,
} from '../conduct/judge.js'
import { evidenceFindings, findingRows } from '../conduct/rows.js'
import type { NewConductFinding } from '../conduct/store.js'
import { directReports, type ReportingLines } from '../core/org.js'
import { canReadConversation, canReadDevelopmentSummary } from '../core/policy.js'
import type { CoreStore } from '../core/store.js'
import type { Person, Viewer } from '../core/types.js'
import type { WorkItem } from '../evidence/model.js'
import { localDate } from '../flows/engine.js'
import type { Reader } from '../security/audit.js'
import type { FieldVault, SealedRef } from '../security/vault.js'
import {
  CALENDAR_AHEAD_DAYS,
  type CalendarOneOnOne,
  type MeetingCalendar,
  type OneOnOneStatus,
  withRecordings,
} from './calendar.js'
import { conversationTeam, readMeetingClimate } from './climate.js'
import { MAX_LINES, MAX_TRANSCRIPT_CHARS, renderLines, transcriptLineSchema } from './lines.js'
import {
  AGENT,
  draftRubric,
  feedbackContext,
  type MeetingReading,
  readChatFeedbacks,
  readMeeting,
  suggestFeedback,
} from './reader.js'
import {
  AGENDA_CRITERION,
  type CriterionResult,
  criterionLabel,
  criterionName,
  DEFAULT_NO_CONVERSATION_DAYS,
  EXAMPLE_CRITERION,
  type MeetingPart,
  meetingParts,
  partScore,
  type RubricDefinition,
  rubricDefinitionSchema,
  starterRubric,
} from './rubric.js'
import {
  type ConversationChannel,
  type ConversationKind,
  type ConversationRow,
  type ConversationStore,
  type FeedbackRow,
  type NoteRow,
  noteKinds,
  type RubricVersion,
} from './store.js'

export type ConversationsErrorCode = 'not_found' | 'forbidden' | 'invalid_state' | 'invalid_input'

export class ConversationsError extends Error {
  constructor(
    readonly code: ConversationsErrorCode,
    message: string,
  ) {
    super(message)
    this.name = 'ConversationsError'
  }
}

export const periodDays = { '15d': 15, month: 30, quarter: 90 } as const
export const periodSchema = z.enum(['15d', 'month', 'quarter']).default('15d')
export type PeriodKey = keyof typeof periodDays

const DAY = 24 * 60 * 60 * 1000
const WEEK = 7 * DAY
export const CADENCE_WEEKS = 12
const SIGNALS_FIELD = 'conversation_signals'
const FEEDBACK_FIELD = 'conversation_feedback'
const NOTE_FIELD = 'conversation_note'
const calendarDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

export const noteUpdateSchema = z.object({
  heldWith: z.uuid().nullable().optional(),
  heldOn: calendarDate,
  kind: z.enum(noteKinds).default('conversation'),
  text: z.string().trim().min(3).max(2000),
})
export const noteInputSchema = noteUpdateSchema.extend({ personId: z.uuid() })
const presentStatuses = new Set<Person['status']>(['onboarding', 'active', 'on_leave'])

const pointerSecond = z.number().int().min(0).max(86_400).nullable().optional()
const resultSchema = z.object({ key: z.string().min(1).max(40), met: z.boolean() })

export const findingsSchema = z.object({
  criteria: z
    .array(resultSchema.extend({ at: pointerSecond, note: z.string().trim().max(300).nullable().optional() }))
    .max(20)
    .default([]),
  feedbacks: z
    .array(
      z.object({
        from: z.email(),
        to: z.email(),
        at: pointerSecond,
        quote: z.string().trim().min(1).max(600),
        criteria: z.array(resultSchema).max(8).default([]),
        suggestion: z.string().trim().max(600).nullable().optional(),
      }),
    )
    .max(50)
    .default([]),
  agreements: z.array(z.string().trim().min(1).max(300)).max(20).default([]),
})
export type Findings = z.infer<typeof findingsSchema>

export const inboundConversationSchema = z
  .object({
    source: z
      .string()
      .trim()
      .min(1)
      .max(40)
      .regex(/^[a-z0-9_-]+$/),
    externalId: z.string().trim().min(1).max(200),
    channel: z.enum(['meeting', 'chat']).default('meeting'),
    startedAt: z.iso.datetime({ offset: true }),
    minutes: z.number().int().min(0).max(1440).nullable().optional(),
    participants: z.array(z.email()).min(2).max(100),
    link: z.url().max(2000).nullable().optional(),
    kind: z.enum(['one_on_one', 'results_meeting', 'other']).optional(),
    rubricVersion: z.number().int().positive().optional(),
    findings: findingsSchema.optional(),
    transcript: z.string().min(1).max(MAX_TRANSCRIPT_CHARS).optional(),
    lines: z.array(transcriptLineSchema).min(1).max(MAX_LINES).optional(),
  })
  .refine((input) => !(input.findings && (input.transcript || input.lines)), {
    message: 'send findings or a transcript, not both',
  })
export type InboundConversation = z.input<typeof inboundConversationSchema>

type Signals = {
  part: MeetingPart
  score: number | null
  criteria: { key: string; met: boolean; at: number | null; note: string | null }[]
  agreements: string[]
}

type FeedbackContent = {
  atSecond: number | null
  quote: string
  criteria: CriterionResult[]
  suggestion: string | null
  context?: boolean
}

export type PersonBrief = { id: string; name: string; preferredName: string | null }
export type LeaderBrief = PersonBrief & { positionTitle: string | null; teamName: string | null }

export type ContactView = {
  person: PersonBrief
  lastAt: string | null
  channel: 'meeting' | 'chat' | 'note' | null
  kind: ConversationKind | null
  daysWithout: number | null
  late: boolean
  inPeriod: boolean
  weeks: number[]
}

export type CriterionAggregate = { part: MeetingPart; key: string; name: string; met: number; total: number }

export type FeedbackCriterionAggregate = { key: string; name: string; met: number; total: number }

export type LeaderAlert =
  | { kind: 'no_conversation'; people: number; days: number }
  | { kind: 'weak_criterion'; part: MeetingPart; key: string; name: string }

export type LeaderSummary = {
  leader: LeaderBrief
  people: number
  talkedWith: number
  contacts: ContactView[]
  score: number | null
  previousScore: number | null
  meetings: { oneOnOnes: number; resultsMeetings: number }
  feedbacks: { given: number; withExample: number; criteria: FeedbackCriterionAggregate[] }
  agenda: { oneOnOnes: number; withAgenda: number }
  criteria: CriterionAggregate[]
  alerts: LeaderAlert[]
}

export type PeriodView = { key: PeriodKey; from: string; to: string; days: number }

export type PersonActivity = {
  oneOnOnes: number
  lastOneOnOneAt: string | null
  feedbacksReceived: number
}

export type ReviewEvidence = {
  meetings: {
    conversationId: string
    kind: ConversationKind
    heldAt: string
    withLeader: boolean
    met: string[]
    missed: string[]
    agreements: string[]
  }[]
  feedbacks: {
    conversationId: string
    givenAt: string
    fromLeader: boolean
    quote: string
    suggestion: string | null
    channel?: ConversationChannel
  }[]
  notes: { heldOn: string; kind: NoteRow['kind']; text: string }[]
  work?: WorkItem[]
}

export type PersonEvidence = PersonActivity & {
  notes: { heldOn: string; kind: NoteRow['kind']; text: string }[]
}

type Window = { key: PeriodKey; days: number; from: string; to: string; previousFrom: string }

type Context = {
  people: Person[]
  byId: Map<string, Person>
  lines: ReportingLines
  teams: Map<string, string>
  positions: Map<string, string>
  versions: RubricVersion[]
  current: RubricVersion | null
  today: string
}

export type ConversationsDeps = {
  store: ConversationStore
  core: CoreStore
  vault: FieldVault
  gateway: ModelGateway
  actions: AgentActionLog
  compliance?: ComplianceCases | null
  conductJudge?: boolean
  keepAudio?: boolean
  conductCutoff?: Date
  calendar?: MeetingCalendar | null
  now?: () => Date
  timeZone?: string
}

export type CalendarItemView = {
  person: PersonBrief
  startsAt: string
  status: OneOnOneStatus
  onCalendar: boolean
}

export const CALENDAR_CACHE_MS = 10 * 60 * 1000
const CALENDAR_BATCH = 10

export function stableUuid(seed: string): string {
  const hex = createHash('sha256').update(seed).digest('hex')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`
}

const round1 = (value: number) => Math.round(value * 10) / 10
const average = (values: readonly number[]) =>
  values.length ? round1(values.reduce((sum, value) => sum + value, 0) / values.length) : null

const brief = (person: Person): PersonBrief => ({
  id: person.id,
  name: person.name,
  preferredName: person.preferredName,
})

const firstName = (person: Person) =>
  (person.preferredName ?? person.name).trim().split(/\s+/)[0] ?? person.name

export function effectiveRubric(versions: readonly RubricVersion[], date: string): RubricVersion | null {
  return versions.find((version) => version.publishedAt && (version.effectiveFrom ?? '') <= date) ?? null
}

export function meetingRubric(versions: readonly RubricVersion[], date: string): RubricVersion | null {
  return effectiveRubric(versions, date) ?? versions.findLast((version) => version.publishedAt) ?? null
}

type JudgingContext = {
  source: string
  externalId: string
  heldOn: string
  people: readonly Person[]
  minutes: number | null
  transcript: string
  heldAt: string
  link: string | null
}

export type IngestResult = {
  status: 'stored' | 'ignored' | 'duplicate'
  id?: string
  kind?: ConversationKind
  keepAudio?: true
}

export function needsRescoring(
  known: Pick<ConversationRow, 'kind' | 'rubricVersion'>,
  rubric: Pick<RubricVersion, 'version'> | null,
): boolean {
  if (!rubric || known.kind === 'other') return false
  return known.rubricVersion === null || known.rubricVersion < rubric.version
}

export type LateContact = { leaderId: string; personId: string; since: string; days: number; limit: number }

function daysSince(at: string, now: number): number {
  return Math.max(0, Math.floor((now - new Date(at).getTime()) / DAY))
}

function calendarMeetings(
  items: readonly CalendarOneOnOne[] | undefined,
  person: Person,
  upTo: string,
): string[] {
  const email = person.workEmail.toLowerCase()
  return (items ?? [])
    .filter((item) => item.status === 'held' && item.email === email && item.startsAt <= upTo)
    .map((item) => item.startsAt)
}

function latestContact(
  recorded: Contact | undefined,
  onCalendar: readonly string[],
): Pick<Contact, 'heldAt' | 'channel' | 'kind'> | undefined {
  const last = onCalendar.at(-1)
  return last && (!recorded || recorded.heldAt < last)
    ? { heldAt: last, channel: 'meeting', kind: 'one_on_one' }
    : recorded
}

function contactBaseline(lastAt: string | null, person: Person, first: string | null): string | null {
  if (lastAt) return lastAt
  const started = person.startDate ? new Date(`${person.startDate}T12:00:00Z`).toISOString() : null
  return first && started && started > first ? started : first
}

export class ConversationsService {
  private readonly now: () => Date
  private readonly cutoff: Date
  readonly timeZone: string
  private readonly noteListeners: ((personId: string) => Promise<void>)[] = []
  private readonly calendarCache = new Map<string, { at: number; items: CalendarOneOnOne[] }>()
  private readonly calendarReads = new Map<string, Promise<CalendarOneOnOne[] | null>>()

  constructor(private readonly deps: ConversationsDeps) {
    this.now = deps.now ?? (() => new Date())
    this.cutoff = deps.conductCutoff ?? CONDUCT_JUDGE_CUTOFF
    this.timeZone = deps.timeZone ?? 'America/Sao_Paulo'
  }

  today(): string {
    return localDate(this.now(), this.timeZone)
  }

  tomorrow(): string {
    return localDate(new Date(this.now().getTime() + DAY), this.timeZone)
  }

  async seedStarter(): Promise<boolean> {
    if ((await this.deps.store.rubricVersions()).length > 0) return false
    await this.deps.store.saveDraft(starterRubric, 'starter', null)
    return true
  }

  async rubric(): Promise<{
    current: RubricVersion | null
    draft: RubricVersion | null
    versions: RubricVersion[]
  }> {
    const versions = await this.deps.store.rubricVersions()
    const latest = versions[0]
    return {
      current: effectiveRubric(versions, this.today()),
      draft: latest && !latest.publishedAt ? latest : null,
      versions,
    }
  }

  async effectiveForRecorder(): Promise<RubricVersion | null> {
    return effectiveRubric(await this.deps.store.rubricVersions(), this.today())
  }

  private requireManager(viewer: Viewer): void {
    if (!viewer.roles.includes('people_team') && !viewer.roles.includes('admin')) {
      throw new ConversationsError('forbidden', 'only the people team changes the rubric')
    }
  }

  async saveDraft(viewer: Viewer, input: unknown): Promise<RubricVersion> {
    this.requireManager(viewer)
    const definition = rubricDefinitionSchema.parse(input)
    await this.deps.store.saveDraft(definition, 'person', viewer.personId)
    return (await this.rubric()).draft as RubricVersion
  }

  async draftFromMaterial(viewer: Viewer, material: string): Promise<RubricVersion> {
    this.requireManager(viewer)
    const state = await this.rubric()
    const base = state.draft ?? state.current ?? null
    const definition = await draftRubric(this.deps.gateway, this.deps.actions, {
      material,
      current: base?.definition ?? starterRubric,
      draftedBy: viewer.personId,
    })
    await this.deps.store.saveDraft(definition, 'agent', viewer.personId)
    return (await this.rubric()).draft as RubricVersion
  }

  async publish(viewer: Viewer): Promise<RubricVersion> {
    this.requireManager(viewer)
    const version = await this.deps.store.publishDraft(viewer.personId, this.tomorrow())
    if (version === null) throw new ConversationsError('invalid_state', 'there is no draft to publish')
    const published = (await this.deps.store.rubricVersions()).find((item) => item.version === version)
    return published as RubricVersion
  }

  private signalsRef(row: Pick<ConversationRow, 'id' | 'leaderId' | 'participantIds'>): SealedRef {
    return {
      subject: { kind: 'person', id: row.leaderId ?? (row.participantIds[0] as string) },
      field: SIGNALS_FIELD,
      tier: 'development',
      scope: row.id,
    }
  }

  private feedbackRef(conversationId: string, position: number, receiverId: string): SealedRef {
    return {
      subject: { kind: 'person', id: receiverId },
      field: FEEDBACK_FIELD,
      tier: 'development',
      scope: `${conversationId}:${position}`,
    }
  }

  private async openSignals(reader: Reader, rows: readonly ConversationRow[]): Promise<Map<string, Signals>> {
    const sealed = rows.filter((row) => row.signals)
    const values = await this.deps.vault.read(
      reader,
      sealed.map((row) => ({ ...this.signalsRef(row), sealed: row.signals })),
    )
    const opened = new Map<string, Signals>()
    sealed.forEach((row, index) => {
      const value = values[index]
      if (value) opened.set(row.id, JSON.parse(value) as Signals)
    })
    return opened
  }

  private async openFeedbacks(
    reader: Reader,
    rows: readonly FeedbackRow[],
  ): Promise<Map<string, FeedbackContent>> {
    const values = await this.deps.vault.read(
      reader,
      rows.map((row) => ({
        ...this.feedbackRef(row.conversationId, row.position, row.receiverId),
        sealed: row.content,
      })),
    )
    const opened = new Map<string, FeedbackContent>()
    rows.forEach((row, index) => {
      const value = values[index]
      if (value) opened.set(row.id, JSON.parse(value) as FeedbackContent)
    })
    return opened
  }

  async ingest(raw: unknown): Promise<IngestResult> {
    const input = inboundConversationSchema.parse(raw)
    const people = (await this.deps.core.listPeople()).filter((person) => person.status !== 'offboarded')
    const byEmail = new Map(people.map((person) => [person.workEmail.toLowerCase(), person]))
    const participants = [
      ...new Map(
        input.participants
          .map((email) => byEmail.get(email.toLowerCase()))
          .filter((person): person is Person => person !== undefined)
          .map((person) => [person.id, person]),
      ).values(),
    ]
    if (participants.length < 2) return { status: 'ignored' }
    const heldAt = new Date(input.startedAt).toISOString()
    const rubric = await this.rubricFor(localDate(new Date(heldAt), this.timeZone), input.rubricVersion)
    const definition = rubric?.definition ?? null
    const known = await this.deps.store.findConversation(input.source, input.externalId)
    const transcript = input.lines
      ? renderLines(input.lines, input.startedAt, byEmail)
      : (input.transcript ?? null)
    const meeting = input.channel === 'meeting'
    const judging: JudgingContext | null =
      this.deps.conductJudge === true &&
      meeting &&
      transcript &&
      !known &&
      heldAfterCutoff(new Date(heldAt), this.cutoff)
        ? {
            source: input.source,
            externalId: input.externalId,
            heldOn: localDate(new Date(heldAt), this.timeZone),
            people: participants,
            minutes: input.minutes ?? null,
            transcript,
            heldAt,
            link: input.link ?? null,
          }
        : null
    if (known && !needsRescoring(known, rubric) && !(await this.lacksContext(known, transcript))) {
      const keepAudio = await this.keepsAudio(input.source, input.externalId)
      return { status: 'duplicate', id: known.id, ...(keepAudio ? { keepAudio: true } : {}) }
    }
    let leader: Person | undefined
    let led: Person | undefined
    if (meeting && participants.length === 2) {
      const [a, b] = participants as [Person, Person]
      if (b.leaderId === a.id) [leader, led] = [a, b]
      else if (a.leaderId === b.id) [leader, led] = [b, a]
    }
    let findings: Findings | null = input.findings ? findingsSchema.parse(input.findings) : null
    let resultsMeeting = input.kind === 'results_meeting'
    if (meeting && transcript) {
      const reading = await readMeeting(this.deps.gateway, this.deps.actions, {
        subjectRef: `conversation:${input.source}:${input.externalId}`,
        definition: definition ?? starterRubric,
        part: led ? 'one_on_one' : null,
        participants: participants.map((person) => ({
          email: person.workEmail.toLowerCase(),
          name: person.name,
          leads: participants
            .filter((other) => other.leaderId === person.id)
            .map((other) => other.workEmail.toLowerCase()),
        })),
        transcript,
      })
      findings = this.findingsOf(reading)
      resultsMeeting = resultsMeeting || reading.resultsMeeting
    }
    if (!meeting && transcript && participants.length === 2 && !findings) {
      const [a, b] = participants as [Person, Person]
      const chatLeader = b.leaderId === a.id ? a : a.leaderId === b.id ? b : undefined
      const chatPerson = chatLeader === a ? b : a
      if (chatLeader) {
        try {
          const leaderEmail = chatLeader.workEmail.toLowerCase()
          const given = await readChatFeedbacks(this.deps.gateway, this.deps.actions, {
            subjectRef: `conversation:${input.source}:${input.externalId}`,
            definition: definition ?? starterRubric,
            leader: leaderEmail,
            person: chatPerson.workEmail.toLowerCase(),
            transcript,
          })
          findings = this.findingsOf({
            resultsMeeting: false,
            criteria: [],
            feedbacks: given.filter((feedback) => feedback.from.toLowerCase() === leaderEmail),
            agreements: [],
          })
        } catch (error) {
          console.error('chat feedback not read', error instanceof Error ? error.message : error)
        }
      }
    }
    if (findings && transcript) {
      findings = await this.withContext(findings, transcript, definition ?? starterRubric, byEmail, {
        subjectRef: `conversation:${input.source}:${input.externalId}`,
      })
    }
    let conductFindings: NewConductFinding[] = []
    let judgeVersion: number | null = null
    if (judging) {
      conductFindings = await this.raise(judging, await this.judge(judging))
      judgeVersion = CONDUCT_JUDGE_VERSION
    }
    let kind: ConversationKind = 'other'
    if (meeting && leader && led && input.kind !== 'other' && input.kind !== 'results_meeting') {
      kind = 'one_on_one'
    } else if (meeting && resultsMeeting) {
      const ranked = participants
        .map((person) => ({
          person,
          reports: participants.filter((other) => other.leaderId === person.id).length,
        }))
        .filter((entry) => entry.reports > 0)
        .sort((a, b) => b.reports - a.reports)
      if (ranked[0]) {
        kind = 'results_meeting'
        leader = ranked[0].person
        led = undefined
      }
    }
    const part: MeetingPart | null = kind === 'one_on_one' || kind === 'results_meeting' ? kind : null
    const ids = new Set(participants.map((person) => person.id))
    const signals: Signals | null =
      part && definition
        ? (() => {
            const keys = new Set(definition.parts[part].criteria.map((criterion) => criterion.key))
            const criteria = [
              ...new Map(
                (findings?.criteria ?? [])
                  .filter((criterion) => keys.has(criterion.key))
                  .map((criterion) => [
                    criterion.key,
                    {
                      key: criterion.key,
                      met: criterion.met,
                      at: criterion.at ?? null,
                      note: criterion.note ?? null,
                    },
                  ]),
              ).values(),
            ]
            return {
              part,
              score: partScore(definition, part, criteria),
              criteria,
              agreements: findings?.agreements ?? [],
            }
          })()
        : null
    const feedbackKeys = new Set(definition?.parts.feedback.criteria.map((criterion) => criterion.key) ?? [])
    const feedbacks = (findings?.feedbacks ?? []).flatMap((feedback) => {
      const giver = byEmail.get(feedback.from.toLowerCase())
      const receiver = byEmail.get(feedback.to.toLowerCase())
      if (!giver || !receiver || giver.id === receiver.id || !ids.has(giver.id) || !ids.has(receiver.id))
        return []
      const content: FeedbackContent = {
        atSecond: feedback.at ?? null,
        quote: feedback.quote,
        criteria: feedback.criteria.filter((criterion) => feedbackKeys.has(criterion.key)),
        suggestion: feedback.suggestion ?? null,
        ...(transcript ? { context: true } : {}),
      }
      return [{ giver, receiver, content }]
    })
    const saved = await this.deps.store.saveConversation(
      {
        source: input.source,
        externalId: input.externalId,
        channel: input.channel,
        kind,
        leaderId: leader?.id ?? null,
        personId: kind === 'one_on_one' ? (led?.id ?? null) : null,
        participantIds: [...ids],
        heldAt,
        minutes: input.minutes ?? null,
        link: input.link ?? null,
        rubricVersion: signals ? (rubric?.version ?? null) : null,
        receivedAt: this.now().toISOString(),
      },
      async (id) =>
        signals
          ? this.deps.vault.seal(
              this.signalsRef({ id, leaderId: leader?.id ?? null, participantIds: [...ids] }),
              JSON.stringify(signals),
            )
          : null,
      async (id) =>
        Promise.all(
          feedbacks.map(async (feedback, position) => ({
            position,
            giverId: feedback.giver.id,
            receiverId: feedback.receiver.id,
            givenAt: heldAt,
            content: await this.deps.vault.seal(
              this.feedbackRef(id, position, feedback.receiver.id),
              JSON.stringify(feedback.content),
            ),
          })),
        ),
      conductFindings,
      judgeVersion,
    )
    const { conversation } = saved
    if (meeting && transcript) {
      try {
        const climate = await readMeetingClimate(this.deps.gateway, this.deps.actions, {
          subjectRef: `conversation:${input.source}:${input.externalId}`,
          participants,
          transcript,
        })
        await this.deps.store.saveClimate({
          conversationId: saved.conversation.id,
          teamId: conversationTeam(participants, leader),
          heldOn: localDate(new Date(heldAt), this.timeZone),
          kind,
          sentiment: climate.sentiment,
          themes: climate.themes,
        })
      } catch (error) {
        console.error('meeting climate not read', error instanceof Error ? error.message : error)
      }
    }
    if (kind === 'one_on_one' && leader && led) {
      await this.deps.core.appendEvent({
        id: stableUuid(`one_on_one_held:${conversation.id}`),
        personId: led.id,
        type: 'one_on_one_held',
        occurredAt: heldAt,
        source: 'conversations',
        tier: 'development',
        summary: `1:1 com ${firstName(leader)}`,
        ref: `conversation:${conversation.id}`,
      })
    }
    for (const [position, feedback] of feedbacks.entries()) {
      await this.deps.core.appendEvent({
        id: stableUuid(`feedback_given:${conversation.id}:${position}`),
        personId: feedback.receiver.id,
        type: 'feedback_given',
        occurredAt: heldAt,
        source: 'conversations',
        tier: 'development',
        summary: `Feedback de ${firstName(feedback.giver)}`,
        ref: `conversation:${conversation.id}`,
      })
    }
    const keepAudio = await this.keepsAudio(input.source, input.externalId)
    return { status: 'stored', id: conversation.id, kind, ...(keepAudio ? { keepAudio: true } : {}) }
  }

  private async keepsAudio(source: string, externalId: string): Promise<boolean> {
    const compliance = this.deps.compliance
    if (!this.deps.keepAudio || !compliance) return false
    return compliance.store.has(this.deps.vault.index('compliance_case', `${source}:${externalId}`))
  }

  private caseIndex(): CaseIndex {
    return (field, value) => this.deps.vault.index(field, value)
  }

  private async judge(context: JudgingContext): Promise<ConductFinding[]> {
    const input = {
      setting: 'meeting' as const,
      participants: context.people.map((person) => ({
        email: person.workEmail.toLowerCase(),
        name: person.name,
      })),
      transcript: context.transcript,
      validAt: meetingRange(context.transcript, context.minutes),
    }
    const judgment = await runAgentStep(this.deps.gateway, this.deps.actions, {
      agent: AGENT,
      action: 'judge_conduct',
      subjectRef: `conversation:${context.source}:${context.externalId}`,
      recordedInput: { participants: input.participants.length, length: context.transcript.length },
      recordedOutput: (output) => ({ findings: output.findings.length }),
      call: judgeCall(input),
    })
    return sustainFindings(judgment.findings, input)
  }

  private caseEvidence(context: JudgingContext, findings: readonly EvidenceFinding[]): ComplianceEvidence {
    return {
      source: context.source,
      externalId: context.externalId,
      heldOn: context.heldOn,
      participants: context.people.map((person) => person.workEmail.toLowerCase()),
      conduct: [...new Set(findings.map((finding) => finding.at))],
      findings: [...findings],
      transcript: context.transcript,
    }
  }

  private async raise(
    context: JudgingContext,
    findings: readonly ConductFinding[],
  ): Promise<NewConductFinding[]> {
    if (findings.length === 0) return []
    const compliance = this.deps.compliance
    if (!compliance) return []
    const speakers = new Map(context.people.map((person) => [person.workEmail.toLowerCase(), person.id]))
    const outcome = await sealCaseOnce(
      compliance,
      this.caseIndex(),
      this.caseEvidence(context, evidenceFindings(findings, speakers)),
    )
    if (!outcome?.findingsEndToEnd) return []
    return findingRows({
      findings,
      speakers,
      index: this.caseIndex(),
      source: context.source,
      externalId: context.externalId,
      caseId: outcome.id,
      kind: 'meeting',
      heldAt: context.heldAt,
      link: context.link,
    })
  }

  private findingsOf(reading: MeetingReading): Findings {
    const email = z.email()
    return findingsSchema.parse({
      criteria: reading.criteria.map((criterion) => ({
        key: criterion.key.slice(0, 40),
        met: criterion.met,
        at: criterion.at,
        note: criterion.note?.slice(0, 300) ?? null,
      })),
      feedbacks: reading.feedbacks
        .filter((feedback) => email.safeParse(feedback.from).success && email.safeParse(feedback.to).success)
        .filter((feedback) => feedback.quote.trim())
        .slice(0, 50)
        .map((feedback) => ({
          from: feedback.from,
          to: feedback.to,
          at: feedback.at,
          quote: feedback.quote.trim().slice(0, 600),
          criteria: feedback.criteria
            .slice(0, 8)
            .map((criterion) => ({ key: criterion.key.slice(0, 40), met: criterion.met })),
          suggestion: feedback.suggestion?.trim().slice(0, 600) || null,
        })),
      agreements: reading.agreements
        .map((agreement) => agreement.trim().slice(0, 300))
        .filter(Boolean)
        .slice(0, 20),
    })
  }

  private async lacksContext(known: ConversationRow, transcript: string | null): Promise<boolean> {
    if (!transcript || known.channel !== 'meeting') return false
    const rows = await this.deps.store.feedbacksOfConversations([known.id])
    if (rows.length === 0) return false
    const contents = await this.openFeedbacks({ agent: AGENT, purpose: 'feedback_context' }, rows)
    return [...contents.values()].some((content) => content.suggestion !== null && !content.context)
  }

  private async withContext(
    findings: Findings,
    transcript: string,
    definition: RubricDefinition,
    byEmail: ReadonlyMap<string, Person>,
    input: { subjectRef: string },
  ): Promise<Findings> {
    const who = (email: string) => {
      const person = byEmail.get(email.toLowerCase())
      return person ? `${person.name} <${email.toLowerCase()}>` : email.toLowerCase()
    }
    const feedbacks = await Promise.all(
      findings.feedbacks.map(async (feedback) => {
        const missed = feedback.criteria
          .filter((criterion) => !criterion.met)
          .map((criterion) => criterion.key)
        if (missed.length === 0 && !feedback.suggestion) return feedback
        try {
          const suggestion = await suggestFeedback(this.deps.gateway, this.deps.actions, {
            subjectRef: input.subjectRef,
            definition,
            giver: who(feedback.from),
            receiver: who(feedback.to),
            quote: feedback.quote,
            missed,
            context: feedbackContext(transcript, feedback.quote, feedback.at ?? null),
          })
          return { ...feedback, suggestion }
        } catch (error) {
          console.error('feedback suggestion not read', error instanceof Error ? error.message : error)
          return feedback
        }
      }),
    )
    return { ...findings, feedbacks }
  }

  private async rubricFor(date: string, requested?: number): Promise<RubricVersion | null> {
    const versions = await this.deps.store.rubricVersions()
    if (requested) {
      const asked = versions.find((version) => version.version === requested && version.publishedAt)
      if (asked) return asked
    }
    return meetingRubric(versions, date)
  }

  private window(key: PeriodKey): Window {
    const days = periodDays[key]
    const to = this.now()
    const from = new Date(to.getTime() - days * DAY)
    const previousFrom = new Date(to.getTime() - 2 * days * DAY)
    return {
      key,
      days,
      from: from.toISOString(),
      to: to.toISOString(),
      previousFrom: previousFrom.toISOString(),
    }
  }

  private periodView(window: Window): PeriodView {
    return {
      key: window.key,
      days: window.days,
      from: localDate(new Date(window.from), this.timeZone),
      to: localDate(new Date(window.to), this.timeZone),
    }
  }

  private async context(): Promise<Context> {
    const [people, teams, positions, versions] = await Promise.all([
      this.deps.core.listPeople(),
      this.deps.core.listTeams(),
      this.deps.core.listPositions(),
      this.deps.store.rubricVersions(),
    ])
    const today = this.today()
    return {
      people,
      byId: new Map(people.map((person) => [person.id, person])),
      lines: new Map(people.map((person) => [person.id, person.leaderId])),
      teams: new Map(teams.map((team) => [team.id, team.name])),
      positions: new Map(positions.map((position) => [position.id, position.title])),
      versions,
      current: meetingRubric(versions, today),
      today,
    }
  }

  private leaderBrief(person: Person, ctx: Context): LeaderBrief {
    return {
      ...brief(person),
      positionTitle: person.positionId ? (ctx.positions.get(person.positionId) ?? null) : null,
      teamName: person.teamId ? (ctx.teams.get(person.teamId) ?? null) : null,
    }
  }

  private reportsOf(leaderId: string, ctx: Context): Person[] {
    return directReports(leaderId, ctx.lines)
      .map((id) => ctx.byId.get(id))
      .filter((person): person is Person => person !== undefined && presentStatuses.has(person.status))
      .sort((a, b) => a.name.localeCompare(b.name))
  }

  private async calendarOf(leader: Person, reports: readonly Person[]): Promise<CalendarOneOnOne[] | null> {
    const source = this.deps.calendar
    if (!source?.oneOnOnes || reports.length === 0) return null
    const cached = this.calendarCache.get(leader.id)
    if (cached && this.now().getTime() - cached.at < CALENDAR_CACHE_MS) return cached.items
    const reading = this.readCalendar(source, leader, reports)
    return cached ? cached.items : reading
  }

  private readCalendar(
    source: MeetingCalendar,
    leader: Person,
    reports: readonly Person[],
  ): Promise<CalendarOneOnOne[] | null> {
    const pending = this.calendarReads.get(leader.id)
    if (pending) return pending
    const reading = this.fetchCalendar(source, leader, reports).finally(() =>
      this.calendarReads.delete(leader.id),
    )
    this.calendarReads.set(leader.id, reading)
    return reading
  }

  private async fetchCalendar(
    source: MeetingCalendar,
    leader: Person,
    reports: readonly Person[],
  ): Promise<CalendarOneOnOne[] | null> {
    if (!source.oneOnOnes) return null
    const now = this.now()
    try {
      const items = await source.oneOnOnes(
        leader.workEmail,
        reports.map((person) => person.workEmail),
        new Date(now.getTime() - CADENCE_WEEKS * WEEK).toISOString(),
        new Date(now.getTime() + CALENDAR_AHEAD_DAYS * DAY).toISOString(),
        now.toISOString(),
      )
      this.calendarCache.set(leader.id, { at: now.getTime(), items })
      return items
    } catch (error) {
      console.error(
        `calendar of a leader not read: ${error instanceof Error ? error.message : 'unknown error'}`,
      )
      return null
    }
  }

  private async recordedOneOnOnes(leader: Person, reports: readonly Person[]) {
    const now = this.now()
    const rows = await this.deps.store.ledBy(
      [leader.id],
      new Date(now.getTime() - CADENCE_WEEKS * WEEK).toISOString(),
      now.toISOString(),
    )
    return rows.flatMap((row) => {
      const person = reports.find((report) => report.id === row.personId)
      return row.kind === 'one_on_one' && person
        ? [{ email: person.workEmail, heldAt: row.heldAt, minutes: row.minutes }]
        : []
    })
  }

  async warmCalendars(): Promise<void> {
    const source = this.deps.calendar
    if (!source?.oneOnOnes) return
    const ctx = await this.context()
    const leaders = ctx.people.filter(
      (person) => presentStatuses.has(person.status) && this.reportsOf(person.id, ctx).length > 0,
    )
    for (let index = 0; index < leaders.length; index += CALENDAR_BATCH) {
      await Promise.all(
        leaders
          .slice(index, index + CALENDAR_BATCH)
          .map((leader) => this.readCalendar(source, leader, this.reportsOf(leader.id, ctx))),
      )
    }
  }

  private async calendarsOf(leaders: readonly Person[], ctx: Context) {
    const calendars = new Map<string, CalendarOneOnOne[]>()
    if (!this.deps.calendar?.oneOnOnes) return calendars
    for (let index = 0; index < leaders.length; index += CALENDAR_BATCH) {
      const batch = leaders.slice(index, index + CALENDAR_BATCH)
      const read = await Promise.all(
        batch.map((leader) => this.calendarOf(leader, this.reportsOf(leader.id, ctx))),
      )
      batch.forEach((leader, position) => {
        const items = read[position]
        if (items) calendars.set(leader.id, items)
      })
    }
    return calendars
  }

  private async summaries(
    leaders: readonly Person[],
    ctx: Context,
    window: Window,
    purpose: string,
  ): Promise<{ rows: LeaderSummary[]; scores: number[] }> {
    const ids = leaders.map((leader) => leader.id)
    const now = new Date(window.to).getTime()
    const cadenceFrom = new Date(now - CADENCE_WEEKS * WEEK).toISOString()
    const [meetings, previous, feedbacks, contacts, first, moments, calendars] = await Promise.all([
      this.deps.store.ledBy(ids, window.from, window.to),
      this.deps.store.ledBy(ids, window.previousFrom, window.from),
      this.deps.store.feedbacksGivenBy(ids, window.from, window.to),
      this.deps.store.lastContacts(ids, window.to),
      this.deps.store.firstReceivedAt(),
      this.deps.store.contactsBetween(ids, cadenceFrom, window.to),
      this.calendarsOf(leaders, ctx),
    ])
    const reader: Reader = { agent: AGENT, purpose }
    const signals = await this.openSignals(reader, [...meetings, ...previous])
    const contents = await this.openFeedbacks(reader, feedbacks)
    const definition = ctx.current?.definition ?? null
    const noConversationDays = definition?.minimum.noConversationDays ?? DEFAULT_NO_CONVERSATION_DAYS
    const heldOnCalendar = (leaderId: string, person: Person) =>
      calendarMeetings(calendars.get(leaderId), person, window.to)
    const weeksOf = (leaderId: string, person: Person) => {
      const weeks: number[] = Array.from({ length: CADENCE_WEEKS }, () => 0)
      const held = [
        ...moments
          .filter((moment) => moment.leaderId === leaderId && moment.personId === person.id)
          .map((moment) => moment.heldAt),
        ...heldOnCalendar(leaderId, person),
      ]
      for (const at of held) {
        const back = Math.floor((now - new Date(at).getTime()) / WEEK)
        const index = CADENCE_WEEKS - 1 - back
        if (index >= 0 && index < CADENCE_WEEKS) weeks[index] = (weeks[index] ?? 0) + 1
      }
      return weeks
    }
    const scores: number[] = []
    const rows = leaders.map((leader): LeaderSummary => {
      const reports = this.reportsOf(leader.id, ctx)
      const contactViews = reports.map((person): ContactView => {
        const recorded = contacts.find((item) => item.leaderId === leader.id && item.personId === person.id)
        const contact = latestContact(recorded, heldOnCalendar(leader.id, person))
        const baseline = contactBaseline(contact?.heldAt ?? null, person, first)
        const daysWithout = baseline ? daysSince(baseline, now) : null
        return {
          person: brief(person),
          lastAt: contact?.heldAt ?? null,
          channel: contact?.channel ?? null,
          kind: contact?.kind ?? null,
          daysWithout,
          late: daysWithout !== null && daysWithout > noConversationDays,
          inPeriod: contact !== undefined && contact.heldAt >= window.from,
          weeks: weeksOf(leader.id, person),
        }
      })
      const own = meetings.filter((meeting) => meeting.leaderId === leader.id)
      const ownScores = own.flatMap((meeting) => {
        const score = signals.get(meeting.id)?.score
        return score === null || score === undefined ? [] : [score]
      })
      scores.push(...ownScores)
      const previousScores = previous
        .filter((meeting) => meeting.leaderId === leader.id)
        .flatMap((meeting) => {
          const score = signals.get(meeting.id)?.score
          return score === null || score === undefined ? [] : [score]
        })
      const criteria: CriterionAggregate[] = definition
        ? meetingParts.flatMap((part) =>
            definition.parts[part].criteria.map((criterion) => {
              const results = own
                .filter((meeting) => meeting.kind === part)
                .flatMap(
                  (meeting) =>
                    signals.get(meeting.id)?.criteria.filter((item) => item.key === criterion.key) ?? [],
                )
              return {
                part,
                key: criterion.key,
                name: criterion.name,
                met: results.filter((item) => item.met).length,
                total: results.length,
              }
            }),
          )
        : []
      const agenda = criteria.find((item) => item.part === 'one_on_one' && item.key === AGENDA_CRITERION)
      const given = feedbacks.filter((feedback) => feedback.giverId === leader.id)
      const withExample = given.filter((feedback) =>
        contents.get(feedback.id)?.criteria.some((item) => item.key === EXAMPLE_CRITERION && item.met),
      ).length
      const feedbackCriteria: FeedbackCriterionAggregate[] = definition
        ? definition.parts.feedback.criteria.map((criterion) => {
            const results = given.flatMap(
              (feedback) =>
                contents.get(feedback.id)?.criteria.filter((item) => item.key === criterion.key) ?? [],
            )
            return {
              key: criterion.key,
              name: criterion.name,
              met: results.filter((item) => item.met).length,
              total: results.length,
            }
          })
        : []
      const late = contactViews.filter((contact) => contact.late)
      const alerts: LeaderAlert[] = []
      if (late.length) {
        alerts.push({
          kind: 'no_conversation',
          people: late.length,
          days: Math.max(...late.map((contact) => contact.daysWithout ?? 0)),
        })
      }
      for (const item of criteria) {
        if (item.total >= 2 && item.met / item.total < 0.5) {
          alerts.push({ kind: 'weak_criterion', part: item.part, key: item.key, name: item.name })
        }
      }
      return {
        leader: this.leaderBrief(leader, ctx),
        people: reports.length,
        talkedWith: contactViews.filter((contact) => contact.inPeriod).length,
        contacts: contactViews,
        score: average(ownScores),
        previousScore: average(previousScores),
        meetings: {
          oneOnOnes: own.filter((meeting) => meeting.kind === 'one_on_one').length,
          resultsMeetings: own.filter((meeting) => meeting.kind === 'results_meeting').length,
        },
        feedbacks: { given: given.length, withExample, criteria: feedbackCriteria },
        agenda: { oneOnOnes: agenda?.total ?? 0, withAgenda: agenda?.met ?? 0 },
        criteria,
        alerts,
      }
    })
    return { rows, scores }
  }

  async lateContacts(): Promise<LateContact[]> {
    const ctx = await this.context()
    const limit = ctx.current?.definition.minimum.noConversationDays ?? DEFAULT_NO_CONVERSATION_DAYS
    const leaders = ctx.people.filter(
      (person) => presentStatuses.has(person.status) && this.reportsOf(person.id, ctx).length > 0,
    )
    const now = this.now()
    const [contacts, first] = await Promise.all([
      this.deps.store.lastNoticeContacts(
        leaders.map((leader) => leader.id),
        now.toISOString(),
      ),
      this.deps.store.firstReceivedAt(),
    ])
    return leaders.flatMap((leader) =>
      this.reportsOf(leader.id, ctx).flatMap((person): LateContact[] => {
        const contact = contacts.find((item) => item.leaderId === leader.id && item.personId === person.id)
        const since = contactBaseline(contact?.at ?? null, person, first)
        if (!since) return []
        const days = daysSince(since, now.getTime())
        return days > limit ? [{ leaderId: leader.id, personId: person.id, since, days, limit }] : []
      }),
    )
  }

  async overdueContacts(): Promise<{ limit: number; contacts: LateContact[] }> {
    const ctx = await this.context()
    const limit = ctx.current?.definition.minimum.noConversationDays ?? DEFAULT_NO_CONVERSATION_DAYS
    const leaders = ctx.people.filter(
      (person) => presentStatuses.has(person.status) && this.reportsOf(person.id, ctx).length > 0,
    )
    const now = this.now()
    const upTo = now.toISOString()
    const [recorded, first, calendars] = await Promise.all([
      this.deps.store.lastContacts(
        leaders.map((leader) => leader.id),
        upTo,
      ),
      this.deps.store.firstReceivedAt(),
      this.calendarsOf(leaders, ctx),
    ])
    const contacts = leaders.flatMap((leader) =>
      this.reportsOf(leader.id, ctx).flatMap((person): LateContact[] => {
        const contact = latestContact(
          recorded.find((item) => item.leaderId === leader.id && item.personId === person.id),
          calendarMeetings(calendars.get(leader.id), person, upTo),
        )
        const since = contactBaseline(contact?.heldAt ?? null, person, first)
        if (!since) return []
        const days = daysSince(since, now.getTime())
        return days > limit ? [{ leaderId: leader.id, personId: person.id, since, days, limit }] : []
      }),
    )
    return { limit, contacts }
  }

  async leaders(viewer: Viewer, period: PeriodKey) {
    const ctx = await this.context()
    const window = this.window(period)
    const leaders = ctx.people
      .filter((person) => presentStatuses.has(person.status) && this.reportsOf(person.id, ctx).length > 0)
      .filter((person) => canReadDevelopmentSummary(viewer, person.id, ctx.lines))
      .sort((a, b) => a.name.localeCompare(b.name))
    const { rows, scores } = await this.summaries(leaders, ctx, window, 'leaders_overview')
    return {
      period: this.periodView(window),
      rubric: ctx.current ? { version: ctx.current.version } : null,
      totals: {
        leaders: rows.length,
        talkedWithEveryone: rows.filter((row) => row.people > 0 && row.talkedWith === row.people).length,
        averageScore: average(scores),
        feedbacks: {
          given: rows.reduce((sum, row) => sum + row.feedbacks.given, 0),
          withExample: rows.reduce((sum, row) => sum + row.feedbacks.withExample, 0),
        },
        agenda: {
          oneOnOnes: rows.reduce((sum, row) => sum + row.agenda.oneOnOnes, 0),
          withAgenda: rows.reduce((sum, row) => sum + row.agenda.withAgenda, 0),
        },
      },
      leaders: rows,
    }
  }

  async leader(viewer: Viewer, leaderId: string, period: PeriodKey) {
    const ctx = await this.context()
    const leader = ctx.byId.get(leaderId)
    if (!leader) throw new ConversationsError('not_found', 'person not found')
    if (!canReadDevelopmentSummary(viewer, leaderId, ctx.lines)) {
      throw new ConversationsError('forbidden', 'the viewer does not follow this leader')
    }
    const window = this.window(period)
    const { rows } = await this.summaries([leader], ctx, window, 'leader_page')
    const content =
      viewer.personId === leaderId ? await this.leaderContent(viewer, leader, ctx, window) : null
    const reports = this.reportsOf(leader.id, ctx)
    const items = await this.calendarOf(leader, reports)
    const recordings = items ? await this.recordedOneOnOnes(leader, reports) : []
    const calendar: CalendarItemView[] | null = items
      ? withRecordings(items, recordings).flatMap((item) => {
          const person = reports.find((report) => report.workEmail.toLowerCase() === item.email)
          return person
            ? [
                {
                  person: brief(person),
                  startsAt: item.startsAt,
                  status: item.status,
                  onCalendar: item.onCalendar,
                },
              ]
            : []
        })
      : null
    return {
      period: this.periodView(window),
      rubric: ctx.current ? { version: ctx.current.version } : null,
      summary: rows[0] as LeaderSummary,
      content,
      calendar,
    }
  }

  private definitionOf(ctx: Context, version: number | null): RubricDefinition | null {
    if (version === null) return null
    return ctx.versions.find((item) => item.version === version)?.definition ?? null
  }

  private async leaderContent(viewer: Viewer, leader: Person, ctx: Context, window: Window) {
    const reader: Reader = { personId: viewer.personId, purpose: 'leader_page' }
    const meetings = (await this.deps.store.ledBy([leader.id], window.from, window.to)).filter((meeting) =>
      canReadConversation(viewer, meeting.participantIds),
    )
    const signals = await this.openSignals(reader, meetings)
    const given = await this.deps.store.feedbacksGivenBy([leader.id], window.from, window.to)
    const contents = await this.openFeedbacks(reader, given)
    return {
      meetings: meetings.map((meeting) => {
        const opened = signals.get(meeting.id)
        const definition = this.definitionOf(ctx, meeting.rubricVersion)
        const person = meeting.personId ? ctx.byId.get(meeting.personId) : undefined
        return {
          id: meeting.id,
          kind: meeting.kind,
          heldAt: meeting.heldAt,
          minutes: meeting.minutes,
          person: person ? brief(person) : null,
          score: opened?.score ?? null,
          criteria: (opened?.criteria ?? []).map((criterion) => ({
            key: criterion.key,
            name:
              definition && opened ? criterionName(definition, opened.part, criterion.key) : criterion.key,
            met: criterion.met,
            at: criterion.at,
          })),
        }
      }),
      feedbacks: given.flatMap((feedback) => {
        const content = contents.get(feedback.id)
        const receiver = ctx.byId.get(feedback.receiverId)
        if (!content || !receiver) return []
        const definition = ctx.current?.definition ?? null
        return [
          {
            id: feedback.id,
            conversationId: feedback.conversationId,
            receiver: brief(receiver),
            givenAt: feedback.givenAt,
            quote: content.quote,
            criteria: content.criteria.map((criterion) => ({
              key: criterion.key,
              ...criterionLabel(definition, 'feedback', criterion.key),
              met: criterion.met,
            })),
            suggestion: content.suggestion,
          },
        ]
      }),
    }
  }

  async mine(viewer: Viewer, period: PeriodKey) {
    const ctx = await this.context()
    const window = this.window(period)
    const reader: Reader = { personId: viewer.personId, purpose: 'my_conversations' }
    const rows = (await this.deps.store.withPerson(viewer.personId, window.from, window.to)).filter((row) =>
      canReadConversation(viewer, row.participantIds),
    )
    const signals = await this.openSignals(reader, rows)
    return {
      period: this.periodView(window),
      conversations: rows.map((row) => ({
        id: row.id,
        kind: row.kind,
        heldAt: row.heldAt,
        minutes: row.minutes,
        role:
          row.leaderId === viewer.personId
            ? 'leader'
            : row.personId === viewer.personId
              ? 'led'
              : 'participant',
        with: row.participantIds
          .filter((id) => id !== viewer.personId)
          .map((id) => ctx.byId.get(id))
          .filter((person): person is Person => person !== undefined)
          .map(brief),
        score: signals.get(row.id)?.score ?? null,
      })),
    }
  }

  async conversation(viewer: Viewer, id: string) {
    const row = await this.deps.store.getConversation(id)
    if (!row) throw new ConversationsError('not_found', 'conversation not found')
    const reader: Reader = { personId: viewer.personId, purpose: 'conversation_page' }
    if (!canReadConversation(viewer, row.participantIds)) {
      await this.deps.vault.denied(reader, this.signalsRef(row))
      throw new ConversationsError('forbidden', 'only the people in a conversation read it')
    }
    const ctx = await this.context()
    const signals = (await this.openSignals(reader, [row])).get(row.id) ?? null
    const feedbackRows = await this.deps.store.feedbacksOfConversations([row.id])
    const contents = await this.openFeedbacks(reader, feedbackRows)
    const definition = this.definitionOf(ctx, row.rubricVersion) ?? ctx.current?.definition ?? null
    const person = (personId: string | null) => {
      const found = personId ? ctx.byId.get(personId) : undefined
      return found ? brief(found) : null
    }
    return {
      id: row.id,
      channel: row.channel,
      kind: row.kind,
      heldAt: row.heldAt,
      minutes: row.minutes,
      link: row.link,
      leader: person(row.leaderId),
      person: person(row.personId),
      participants: row.participantIds.flatMap((participantId) => {
        const found = person(participantId)
        return found ? [found] : []
      }),
      rubricVersion: row.rubricVersion,
      score: signals?.score ?? null,
      criteria: (signals?.criteria ?? []).map((criterion) => {
        const known =
          signals && definition?.parts[signals.part].criteria.find((item) => item.key === criterion.key)
        return {
          key: criterion.key,
          name: known?.name ?? criterion.key,
          detail: known?.detail ?? null,
          met: criterion.met,
          at: criterion.at,
          note: criterion.note,
        }
      }),
      agreements: signals?.agreements ?? [],
      feedbacks: feedbackRows.flatMap((feedback) => {
        const content = contents.get(feedback.id)
        const giver = person(feedback.giverId)
        const receiver = person(feedback.receiverId)
        if (!content || !giver || !receiver) return []
        return [
          {
            id: feedback.id,
            giver,
            receiver,
            at: content.atSecond,
            quote: content.quote,
            criteria: content.criteria.map((criterion) => ({
              key: criterion.key,
              ...criterionLabel(definition, 'feedback', criterion.key),
              met: criterion.met,
            })),
            suggestion: content.suggestion,
          },
        ]
      }),
    }
  }

  private requirePeopleTeam(viewer: Viewer): void {
    if (!viewer.roles.includes('people_team')) {
      throw new ConversationsError('forbidden', 'only the people team does this')
    }
  }

  private noteRef(note: Pick<NoteRow, 'id' | 'personId'>): SealedRef {
    return {
      subject: { kind: 'person', id: note.personId },
      field: NOTE_FIELD,
      tier: 'development',
      scope: note.id,
    }
  }

  private async checkNote(input: z.infer<typeof noteUpdateSchema>, personId: string) {
    const [person, heldWith] = await Promise.all([
      this.deps.core.getPerson(personId),
      input.heldWith ? this.deps.core.getPerson(input.heldWith) : Promise.resolve(undefined),
    ])
    if (!person) throw new ConversationsError('not_found', 'person not found')
    if (input.heldWith && !heldWith) throw new ConversationsError('not_found', 'person not found')
    if (input.heldWith === personId)
      throw new ConversationsError('invalid_input', 'a note is about someone else')
    if (input.heldOn > this.today())
      throw new ConversationsError('invalid_input', 'the conversation already happened')
  }

  private async noteView(viewer: Viewer, note: NoteRow, text: string) {
    const ids = [note.personId, note.heldWith, note.writtenBy].filter((id): id is string => id !== null)
    const found = new Map(
      (await Promise.all(ids.map((id) => this.deps.core.getPerson(id))))
        .filter((person): person is Person => person !== undefined)
        .map((person) => [person.id, brief(person)]),
    )
    return {
      id: note.id,
      person: found.get(note.personId) ?? null,
      heldWith: note.heldWith ? (found.get(note.heldWith) ?? null) : null,
      heldOn: note.heldOn,
      kind: note.kind,
      text,
      writtenBy: found.get(note.writtenBy) ?? null,
      writtenAt: note.writtenAt,
      updatedAt: note.updatedAt,
      canEdit: note.writtenBy === viewer.personId && viewer.roles.includes('people_team'),
    }
  }

  async activityOf(personId: string, from: string): Promise<PersonActivity> {
    const since = `${from}T00:00:00Z`
    const until = this.now().toISOString()
    const [held, feedbacks] = await Promise.all([
      this.deps.store.withPerson(personId, since, until),
      this.deps.store.feedbacksReceivedBy(personId, since, until),
    ])
    const oneOnOnes = held.filter((row) => row.kind === 'one_on_one' && row.personId === personId)
    return {
      oneOnOnes: oneOnOnes.length,
      lastOneOnOneAt: oneOnOnes[0]?.heldAt ?? null,
      feedbacksReceived: feedbacks.length,
    }
  }

  participantsOf(conversationIds: readonly string[]): Promise<Map<string, string[]>> {
    return this.deps.store.participantsOf(conversationIds)
  }

  async reviewEvidenceOf(
    reader: Reader,
    personId: string,
    from: string,
    to: string,
  ): Promise<ReviewEvidence> {
    const since = `${from}T00:00:00Z`
    const until = `${to}T23:59:59Z`
    const [person, held, feedbacks, notes, versions] = await Promise.all([
      this.deps.core.getPerson(personId),
      this.deps.store.withPerson(personId, since, until),
      this.deps.store.feedbacksReceivedBy(personId, since, until),
      this.deps.store.notesOf(personId, from),
      this.deps.store.rubricVersions(),
    ])
    const leaderId = person?.leaderId ?? null
    const [signals, contents, texts] = await Promise.all([
      this.openSignals(reader, held),
      this.openFeedbacks(reader, feedbacks),
      this.deps.vault.read(
        reader,
        notes.map((row) => ({ ...this.noteRef(row), sealed: row.content })),
      ),
    ])
    const definitionOf = (version: number | null) =>
      versions.find((candidate) => candidate.version === version)?.definition
    return {
      meetings: held.map((row) => {
        const found = signals.get(row.id)
        const definition = definitionOf(row.rubricVersion)
        const name = (key: string) => (found && definition ? criterionName(definition, found.part, key) : key)
        return {
          conversationId: row.id,
          kind: row.kind,
          heldAt: row.heldAt,
          withLeader: leaderId !== null && row.participantIds.includes(leaderId),
          met:
            found?.criteria.filter((criterion) => criterion.met).map((criterion) => name(criterion.key)) ??
            [],
          missed:
            found?.criteria.filter((criterion) => !criterion.met).map((criterion) => name(criterion.key)) ??
            [],
          agreements: found?.agreements ?? [],
        }
      }),
      feedbacks: feedbacks.flatMap((row) => {
        const content = contents.get(row.id)
        if (!content) return []
        return [
          {
            conversationId: row.conversationId,
            givenAt: row.givenAt,
            fromLeader: row.giverId === leaderId,
            quote: content.quote,
            suggestion: content.suggestion,
            channel: row.channel ?? 'meeting',
          },
        ]
      }),
      notes: notes
        .map((row, index) => ({ heldOn: row.heldOn, kind: row.kind, text: texts[index] ?? '' }))
        .filter((note) => note.heldOn <= to),
    }
  }

  async evidenceOf(reader: Reader, personId: string, from: string): Promise<PersonEvidence> {
    const [activity, notes] = await Promise.all([
      this.activityOf(personId, from),
      this.deps.store.notesOf(personId, from),
    ])
    const texts = await this.deps.vault.read(
      reader,
      notes.map((row) => ({ ...this.noteRef(row), sealed: row.content })),
    )
    return {
      ...activity,
      notes: notes.map((row, index) => ({ heldOn: row.heldOn, kind: row.kind, text: texts[index] ?? '' })),
    }
  }

  async writeNote(viewer: Viewer, raw: unknown) {
    this.requirePeopleTeam(viewer)
    const input = noteInputSchema.parse(raw)
    await this.checkNote(input, input.personId)
    const id = randomUUID()
    const content = await this.deps.vault.seal(this.noteRef({ id, personId: input.personId }), input.text)
    const note = await this.deps.store.insertNote({
      id,
      personId: input.personId,
      heldWith: input.heldWith ?? null,
      heldOn: input.heldOn,
      kind: input.kind,
      content,
      writtenBy: viewer.personId,
    })
    if (input.kind === 'conversation')
      for (const listener of this.noteListeners)
        listener(input.personId).catch((error: unknown) =>
          console.error('note listener failed', error instanceof Error ? error.message : error),
        )
    return this.noteView(viewer, note, input.text)
  }

  onNote(listener: (personId: string) => Promise<void>): void {
    this.noteListeners.push(listener)
  }

  async notes(viewer: Viewer, personId: string) {
    const person = await this.deps.core.getPerson(personId)
    if (!person) throw new ConversationsError('not_found', 'person not found')
    const reader: Reader = { personId: viewer.personId, purpose: 'person_notes' }
    if (!canReadDevelopmentSummary(viewer, personId, await this.deps.core.reportingLines())) {
      await this.deps.vault.denied(reader, {
        subject: { kind: 'person', id: personId },
        field: NOTE_FIELD,
        tier: 'development',
      })
      throw new ConversationsError(
        'forbidden',
        'the viewer does not read the development data of this person',
      )
    }
    const rows = await this.deps.store.notesOf(personId)
    const values = await this.deps.vault.read(
      reader,
      rows.map((row) => ({ ...this.noteRef(row), sealed: row.content })),
    )
    return Promise.all(rows.map((row, index) => this.noteView(viewer, row, values[index] ?? '')))
  }

  private async ownNote(viewer: Viewer, id: string): Promise<NoteRow> {
    this.requirePeopleTeam(viewer)
    const note = await this.deps.store.getNote(id)
    if (!note) throw new ConversationsError('not_found', 'note not found')
    if (note.writtenBy !== viewer.personId) {
      throw new ConversationsError('forbidden', 'only who wrote a note changes it')
    }
    return note
  }

  async updateNote(viewer: Viewer, id: string, raw: unknown) {
    const note = await this.ownNote(viewer, id)
    const input = noteUpdateSchema.parse(raw)
    await this.checkNote(input, note.personId)
    const updated = await this.deps.store.updateNote(id, {
      heldWith: input.heldWith ?? null,
      heldOn: input.heldOn,
      kind: input.kind,
      content: await this.deps.vault.seal(this.noteRef(note), input.text),
    })
    return this.noteView(viewer, updated, input.text)
  }

  async deleteNote(viewer: Viewer, id: string): Promise<void> {
    await this.ownNote(viewer, id)
    await this.deps.store.deleteNote(id)
  }
}
