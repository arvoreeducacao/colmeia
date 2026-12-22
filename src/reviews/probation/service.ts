import { randomUUID } from 'node:crypto'
import type { AgentActionLog } from '../../agents/actions.js'
import { type ModelGateway, ModelGatewayError } from '../../agents/gateway.js'
import type { PersonActivity, PersonEvidence } from '../../conversations/service.js'
import { isLeaderOf } from '../../core/org.js'
import { canReadAssessment } from '../../core/policy.js'
import type { CoreStore } from '../../core/store.js'
import type { Person, Viewer } from '../../core/types.js'
import { localDate } from '../../flows/engine.js'
import type { HiringEvidence } from '../../recruiting/evidence.js'
import type { Reader } from '../../security/audit.js'
import type { FieldVault, SealedRef } from '../../security/vault.js'
import type { HandlerResult } from '../../slack/door.js'
import type { SlackThreads } from '../../slack/threads.js'
import type { SlackDirect } from '../../slack/web-api.js'
import {
  cancelInputSchema,
  DEFAULT_CHECKPOINTS,
  dayOf,
  decisionInputSchema,
  dueOn,
  type ExtraQuestions,
  lastCheckpointDay,
  MAX_ANSWER_LENGTH,
  MAX_READ_ATTEMPTS,
  type QuestionPartState,
  type QuestionsState,
  questionPartSchema,
  type Reading,
  readingSchema,
  schedule,
  startInputSchema,
  suggestedQuestions,
} from './model.js'
import { AGENT, readCheckpoint } from './reader.js'
import { PROBATION_PREFIX, probationText } from './slack.js'
import type { CheckinRow, CheckpointRow, PeriodRow, ProbationStore, Respondent } from './store.js'

export type ProbationErrorCode = 'not_found' | 'forbidden' | 'invalid_state' | 'invalid_input'

export class ProbationError extends Error {
  constructor(
    readonly code: ProbationErrorCode,
    message: string,
  ) {
    super(message)
    this.name = 'ProbationError'
  }
}

export type HiringSource = {
  applicationOf(personId: string): Promise<string | null>
  evidence(applicationId: string): Promise<HiringEvidence | undefined>
  partnerOf(applicationId: string): Promise<string | null>
}

export type ActivitySource = {
  activityOf(personId: string, from: string): Promise<PersonActivity>
  evidenceOf(reader: Reader, personId: string, from: string): Promise<PersonEvidence>
}

export type ProbationSlack = { direct: SlackDirect; threads: Pick<SlackThreads, 'link'> }

export type ProbationDeps = {
  store: ProbationStore
  core: CoreStore
  vault: FieldVault
  gateway: ModelGateway
  actions: AgentActionLog
  hiring: HiringSource
  activity: ActivitySource
  slack?: ProbationSlack | null
  baseUrl: string
  now?: () => Date
  timeZone?: string
}

type Released = Record<Respondent, boolean>

const READING_FIELD = 'probation_reading'
const ANSWER_FIELD = 'probation_checkin'
const NOTE_FIELD = 'probation_decision_note'
const openCheckpoint = new Set<CheckpointRow['status']>(['scheduled', 'asking', 'ready'])
const beforeReading = new Set<CheckpointRow['status']>(['scheduled', 'asking'])
const agentReader = (purpose: string): Reader => ({ agent: AGENT, purpose })

const shortError = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 300)

export const firstName = (person: Pick<Person, 'name' | 'preferredName'>) =>
  (person.preferredName ?? person.name).trim().split(/\s+/)[0] ?? person.name

const brief = (person: Person | undefined) =>
  person ? { id: person.id, name: person.name, preferredName: person.preferredName } : null

export class ProbationService {
  private readonly now: () => Date
  private readonly timeZone: string
  private ticking = false
  private ticker: NodeJS.Timeout | null = null

  constructor(private readonly deps: ProbationDeps) {
    this.now = deps.now ?? (() => new Date())
    this.timeZone = deps.timeZone ?? 'America/Sao_Paulo'
  }

  today(): string {
    return localDate(this.now(), this.timeZone)
  }

  private readingRef(period: PeriodRow, checkpoint: Pick<CheckpointRow, 'id'>): SealedRef {
    return {
      subject: { kind: 'person', id: period.personId },
      field: READING_FIELD,
      tier: 'development',
      scope: checkpoint.id,
    }
  }

  private answerRef(period: PeriodRow, checkin: Pick<CheckinRow, 'id'>): SealedRef {
    return {
      subject: { kind: 'person', id: period.personId },
      field: ANSWER_FIELD,
      tier: 'development',
      scope: checkin.id,
    }
  }

  private noteRef(period: PeriodRow, checkpoint: Pick<CheckpointRow, 'id'>): SealedRef {
    return {
      subject: { kind: 'person', id: period.personId },
      field: NOTE_FIELD,
      tier: 'development',
      scope: checkpoint.id,
    }
  }

  private personUrl(personId: string): string {
    return `${this.deps.baseUrl.replace(/\/$/, '')}/people/${personId}`
  }

  private async open(input: {
    person: Person
    startDate: string
    source: PeriodRow['source']
    startedBy: string | null
  }): Promise<PeriodRow | 'over' | 'exists'> {
    const plan = schedule(input.startDate, DEFAULT_CHECKPOINTS, this.today())
    if (plan.every((checkpoint) => checkpoint.status === 'missed')) return 'over'
    const applicationId = await this.deps.hiring.applicationOf(input.person.id)
    const partnerId = applicationId ? await this.deps.hiring.partnerOf(applicationId) : null
    const period = await this.deps.store.createPeriod({
      id: randomUUID(),
      personId: input.person.id,
      startDate: input.startDate,
      applicationId,
      partnerId,
      source: input.source,
      startedBy: input.startedBy,
      checkpoints: plan.map((checkpoint) => ({ ...checkpoint, id: randomUUID() })),
    })
    return period ?? 'exists'
  }

  async startFromAdmission(personId: string): Promise<PeriodRow | undefined> {
    const person = await this.deps.core.getPerson(personId)
    if (!person?.startDate || person.status === 'offboarded') return undefined
    const opened = await this.open({
      person,
      startDate: person.startDate,
      source: 'admission',
      startedBy: null,
    })
    return typeof opened === 'string' ? undefined : opened
  }

  listen(events: CoreStore['events']): void {
    events.on('timeline.appended', (event) => {
      if (event.type !== 'admission_completed') return
      this.startFromAdmission(event.personId).catch((error: unknown) =>
        console.error('probation start failed', shortError(error)),
      )
    })
    events.on('person.offboarded', (person) => {
      this.deps.store
        .openOfPerson(person.id)
        .then((period) =>
          period ? this.deps.store.closePeriod(period.id, 'cancelled', probationText.offboarded) : false,
        )
        .catch((error: unknown) => console.error('probation close failed', shortError(error)))
    })
  }

  async tick(): Promise<void> {
    if (this.ticking) return
    this.ticking = true
    try {
      const today = this.today()
      const periods = await this.deps.store.periods({ open: true })
      const checkpoints = await this.deps.store.checkpoints(periods.map((period) => period.id))
      for (const period of periods) {
        for (const checkpoint of checkpoints.filter((candidate) => candidate.periodId === period.id)) {
          await this.advance(period, checkpoint, today).catch((error: unknown) =>
            console.error(`probation checkpoint ${checkpoint.id} failed`, shortError(error)),
          )
        }
      }
    } finally {
      this.ticking = false
    }
  }

  startTicker(intervalMs = 15 * 60 * 1000): void {
    if (this.ticker) return
    this.ticker = setInterval(() => {
      this.tick().catch((error: unknown) => console.error('probation tick failed', shortError(error)))
    }, intervalMs)
    this.ticker.unref()
  }

  stopTicker(): void {
    if (this.ticker) clearInterval(this.ticker)
    this.ticker = null
  }

  private async advance(period: PeriodRow, checkpoint: CheckpointRow, today: string): Promise<void> {
    let status = checkpoint.status
    if (status === 'scheduled') {
      if (checkpoint.askOn > today) return
      await this.beginAsking(period, checkpoint)
      status = 'asking'
    }
    if (status === 'asking') {
      const released = await this.released()
      const checkins = await this.checkinsOf(period, checkpoint, released)
      await this.ask(period, checkpoint, checkins, released)
      const answered = checkins.length > 0 && checkins.every((checkin) => checkin.answer !== null)
      if (answered || checkpoint.readOn <= today) await this.read(period, checkpoint)
      return
    }
    if (status === 'ready' && checkpoint.dueOn < today && !checkpoint.overdueCalledAt) {
      await this.callPartner(period, checkpoint, 'overdue')
    }
  }

  private async beginAsking(period: PeriodRow, checkpoint: CheckpointRow): Promise<void> {
    const person = await this.deps.core.getPerson(period.personId)
    if (!person) return
    await this.deps.store.addCheckin({
      id: randomUUID(),
      checkpointId: checkpoint.id,
      respondent: 'person',
      respondentId: person.id,
    })
    await this.deps.store.moveCheckpoint(checkpoint.id, ['scheduled'], 'asking')
  }

  private async checkinsOf(
    period: PeriodRow,
    checkpoint: CheckpointRow,
    released: Released,
  ): Promise<CheckinRow[]> {
    const checkins = await this.deps.store.checkins([checkpoint.id])
    if (!released.leader || checkins.some((checkin) => checkin.respondent === 'leader')) return checkins
    const person = await this.deps.core.getPerson(period.personId)
    if (!person?.leaderId) return checkins
    await this.deps.store.addCheckin({
      id: randomUUID(),
      checkpointId: checkpoint.id,
      respondent: 'leader',
      respondentId: person.leaderId,
    })
    return this.deps.store.checkins([checkpoint.id])
  }

  private async ask(
    period: PeriodRow,
    checkpoint: CheckpointRow,
    checkins: CheckinRow[],
    released: Released,
  ): Promise<void> {
    const { slack, core } = this.deps
    if (!slack) return
    const person = await core.getPerson(period.personId)
    if (!person) return
    const extra =
      checkpoint.day === lastCheckpointDay && checkins.some((checkin) => !checkin.askedAt)
        ? await this.askedQuestions()
        : { person: [], leader: [] }
    for (const checkin of checkins) {
      if (checkin.askedAt || !released[checkin.respondent]) continue
      try {
        const respondent =
          checkin.respondentId === person.id ? person : await core.getPerson(checkin.respondentId)
        if (!respondent || respondent.status === 'offboarded') continue
        const userId = await slack.direct.userByEmail(respondent.workEmail.toLowerCase())
        if (!userId) continue
        const leader = person.leaderId ? await core.getPerson(person.leaderId) : undefined
        const text =
          checkin.respondent === 'person'
            ? probationText.askPerson(firstName(person), checkpoint.day, leader !== undefined)
            : probationText.askLeader(
                firstName(respondent),
                firstName(person),
                checkpoint.day,
                checkpoint.dueOn,
              )
        const posted = await slack.direct.direct(userId, {
          text: text + probationText.extra(extra[checkin.respondent]),
        })
        await slack.threads.link({
          subjectRef: `${PROBATION_PREFIX}${checkin.id}`,
          channel: posted.channel,
          threadTs: posted.ts,
          slackUser: userId,
          personId: respondent.id,
          notifiedStatus: 'asked',
        })
        await this.deps.store.markAsked(checkin.id)
      } catch (error) {
        console.error(`probation check-in ${checkin.id} not sent`, shortError(error))
      }
    }
  }

  private async read(period: PeriodRow, checkpoint: CheckpointRow): Promise<void> {
    const { store, core, vault } = this.deps
    const attempts = await store.countReadAttempt(checkpoint.id)
    const reader = agentReader('probation_reading')
    const [person, checkins, all, positions, teams] = await Promise.all([
      core.getPerson(period.personId),
      store.checkins([checkpoint.id]),
      store.checkpoints([period.id]),
      core.listPositions(),
      core.listTeams(),
    ])
    if (!person) return
    let reading: Reading | null = null
    try {
      const answers = await vault.read(
        reader,
        checkins.map((checkin) => ({ ...this.answerRef(period, checkin), sealed: checkin.answer })),
      )
      const earlier = all.filter((candidate) => candidate.day < checkpoint.day)
      const earlierReadings = await this.openReadings(reader, period, earlier)
      reading = await readCheckpoint(this.deps.gateway, this.deps.actions, {
        subjectRef: `probation_checkpoint:${checkpoint.id}`,
        day: checkpoint.day,
        dayToday: dayOf(period.startDate, this.today()),
        role: positions.find((position) => position.id === person.positionId)?.title ?? null,
        team: teams.find((team) => team.id === person.teamId)?.name ?? null,
        hiring: period.applicationId
          ? ((await this.deps.hiring.evidence(period.applicationId)) ?? null)
          : null,
        answers: checkins.map((checkin, index) => ({
          respondent: checkin.respondent,
          answer: answers[index] ?? null,
        })),
        evidence: await this.deps.activity.evidenceOf(reader, period.personId, period.startDate),
        previous: earlier.map((item) => ({
          day: item.day,
          decision: item.decision,
          summary: earlierReadings.get(item.id)?.summary ?? null,
        })),
      })
    } catch (error) {
      const off = error instanceof ModelGatewayError && error.code === 'not_configured'
      if (!off && attempts < MAX_READ_ATTEMPTS) {
        console.error(`probation reading ${checkpoint.id} failed`, shortError(error))
        return
      }
    }
    const sealed = reading
      ? await vault.seal(this.readingRef(period, checkpoint), JSON.stringify(reading))
      : null
    if (!(await store.saveReading(checkpoint.id, sealed))) return
    if (reading?.risk) await this.callPartner(period, checkpoint, 'risk')
  }

  private async openReadings(
    reader: Reader,
    period: PeriodRow,
    checkpoints: readonly CheckpointRow[],
  ): Promise<Map<string, Reading>> {
    const withReading = checkpoints.filter((checkpoint) => checkpoint.reading !== null)
    const values = await this.deps.vault.read(
      reader,
      withReading.map((checkpoint) => ({
        ...this.readingRef(period, checkpoint),
        sealed: checkpoint.reading,
      })),
    )
    const readings = new Map<string, Reading>()
    withReading.forEach((checkpoint, index) => {
      const value = values[index]
      if (!value) return
      const parsed = readingSchema.safeParse(JSON.parse(value))
      if (parsed.success) readings.set(checkpoint.id, parsed.data)
    })
    return readings
  }

  private async callPartner(
    period: PeriodRow,
    checkpoint: CheckpointRow,
    reason: 'risk' | 'overdue' | 'end',
  ): Promise<void> {
    const { store, core, slack } = this.deps
    if (
      reason !== 'end' &&
      !(await store.markCalled(checkpoint.id, reason === 'risk' ? 'called_at' : 'overdue_called_at'))
    )
      return
    const partnerId = period.partnerId ?? period.startedBy
    if (!slack || !partnerId) return
    try {
      const [partner, person] = await Promise.all([
        core.getPerson(partnerId),
        core.getPerson(period.personId),
      ])
      if (!partner || !person || partner.status === 'offboarded') return
      const leader = person.leaderId ? await core.getPerson(person.leaderId) : undefined
      const userId = await slack.direct.userByEmail(partner.workEmail.toLowerCase())
      if (!userId) return
      const leaderName = leader ? firstName(leader) : 'a liderança'
      const url = this.personUrl(person.id)
      const text =
        reason === 'risk'
          ? probationText.risk(firstName(person), checkpoint.day, leaderName, url)
          : reason === 'overdue'
            ? probationText.overdue(firstName(person), checkpoint.day, checkpoint.dueOn, leaderName, url)
            : probationText.ended(firstName(person), checkpoint.day, url)
      await slack.direct.direct(userId, { text })
    } catch (error) {
      console.error(`probation call for ${checkpoint.id} not sent`, shortError(error))
    }
  }

  private async checkinContext(checkinId: string) {
    const checkin = await this.deps.store.checkin(checkinId)
    const checkpoint = checkin ? await this.deps.store.checkpoint(checkin.checkpointId) : undefined
    const period = checkpoint ? await this.deps.store.period(checkpoint.periodId) : undefined
    return checkin && checkpoint && period ? { checkin, checkpoint, period } : undefined
  }

  async answer(viewer: Viewer, checkinId: string, text: string): Promise<HandlerResult> {
    const found = await this.checkinContext(checkinId)
    if (!found || found.checkin.respondentId !== viewer.personId) {
      return { status: 'asked', messages: [{ text: probationText.notYours }] }
    }
    const { checkin, checkpoint, period } = found
    if (period.status !== 'open' || !openCheckpoint.has(checkpoint.status)) {
      return { status: 'closed', messages: [{ text: probationText.closed }] }
    }
    const ref = this.answerRef(period, checkin)
    const previous = checkin.answer
      ? await this.deps.vault.readOne(agentReader('probation_answer'), { ...ref, sealed: checkin.answer })
      : null
    const combined = (previous ? `${previous}\n\n${text.trim()}` : text.trim()).slice(0, MAX_ANSWER_LENGTH)
    await this.deps.store.saveAnswer(checkin.id, await this.deps.vault.seal(ref, combined))
    return {
      status: 'answered',
      messages: [{ text: previous ? probationText.thanksAgain : probationText.thanks(checkpoint.day) }],
    }
  }

  async awaitingReply(checkinId: string): Promise<boolean> {
    const found = await this.checkinContext(checkinId)
    if (!found) return false
    return (
      found.period.status === 'open' && found.checkpoint.status === 'asking' && found.checkin.answer === null
    )
  }

  async threadUpdate(checkinId: string, notified: string | null): Promise<HandlerResult | null> {
    const found = await this.checkinContext(checkinId)
    if (!found) return { status: 'closed', messages: [] }
    const { checkin, checkpoint, period } = found
    if (period.status !== 'open' || !openCheckpoint.has(checkpoint.status))
      return { status: 'closed', messages: [] }
    if (checkin.respondent !== 'leader' || checkpoint.status !== 'ready' || notified === 'ready') return null
    const person = await this.deps.core.getPerson(period.personId)
    if (!person) return null
    return {
      status: 'ready',
      messages: [
        {
          text: probationText.ready(
            firstName(person),
            checkpoint.day,
            checkpoint.dueOn,
            this.personUrl(person.id),
          ),
        },
      ],
    }
  }

  async questions(viewer: Viewer): Promise<QuestionsState> {
    this.requirePeopleTeam(viewer)
    return this.questionsState()
  }

  async saveQuestionDraft(viewer: Viewer, body: unknown): Promise<QuestionsState> {
    this.requirePeopleTeam(viewer)
    await this.deps.store.saveQuestionDraft(questionPartSchema.parse(body), viewer.personId)
    return this.questionsState()
  }

  async approveQuestions(viewer: Viewer, body: unknown): Promise<QuestionsState> {
    this.requirePeopleTeam(viewer)
    await this.deps.store.approveQuestions(questionPartSchema.parse(body), viewer.personId)
    return this.questionsState()
  }

  async removeLeaderQuestions(viewer: Viewer): Promise<QuestionsState> {
    this.requirePeopleTeam(viewer)
    await this.deps.store.removeLeaderQuestions(viewer.personId)
    return this.questionsState()
  }

  private async released(): Promise<Released> {
    const parts = await this.deps.store.questionParts()
    return {
      person: Boolean(parts.get('person')?.approvedAt),
      leader: Boolean(parts.get('leader')?.approvedAt),
    }
  }

  askedQuestions(): Promise<ExtraQuestions> {
    return this.deps.store.extraQuestions()
  }

  private async questionsState(): Promise<QuestionsState> {
    const [asked, parts] = await Promise.all([this.askedQuestions(), this.deps.store.questionParts()])
    const stateOf = (respondent: Respondent): QuestionPartState => {
      const part = parts.get(respondent)
      return {
        questions: asked[respondent],
        approvedAt: part?.approvedAt ?? null,
        draft: part?.approved
          ? null
          : { questions: part?.questions ?? suggestedQuestions[respondent], suggested: !part },
      }
    }
    return { person: stateOf('person'), leader: stateOf('leader') }
  }

  private requirePeopleTeam(viewer: Viewer): void {
    if (!viewer.roles.includes('people_team'))
      throw new ProbationError('forbidden', 'only the people team does this')
  }

  private async requirePeriod(viewer: Viewer, id: string, purpose: string) {
    const period = await this.deps.store.period(id)
    if (!period) throw new ProbationError('not_found', 'probation not found')
    const lines = await this.deps.core.reportingLines()
    if (!canReadAssessment(viewer, period.personId, lines)) {
      await this.deps.vault.denied(
        { personId: viewer.personId, purpose },
        { subject: { kind: 'person', id: period.personId }, field: READING_FIELD, tier: 'development' },
      )
      throw new ProbationError('forbidden', 'the viewer does not read the probation of this person')
    }
    return period
  }

  private async people() {
    const [people, positions, teams] = await Promise.all([
      this.deps.core.listPeople(),
      this.deps.core.listPositions(),
      this.deps.core.listTeams(),
    ])
    return {
      byId: new Map(people.map((person) => [person.id, person])),
      positions: new Map(positions.map((position) => [position.id, position.title])),
      teams: new Map(teams.map((team) => [team.id, team.name])),
    }
  }

  private summary(
    period: PeriodRow,
    checkpoints: readonly CheckpointRow[],
    readings: Map<string, Reading>,
    ctx: Awaited<ReturnType<ProbationService['people']>>,
    released: Released,
  ) {
    const today = this.today()
    const person = ctx.byId.get(period.personId)
    const leader = person?.leaderId ? ctx.byId.get(person.leaderId) : undefined
    const last = checkpoints.at(-1)
    const lastDay = last?.day ?? 0
    const current = checkpoints.find((checkpoint) => openCheckpoint.has(checkpoint.status))
    const latest = [...checkpoints].reverse().find((checkpoint) => readings.has(checkpoint.id))
    const waiting = checkpoints.filter((checkpoint) => checkpoint.status === 'ready')
    return {
      id: period.id,
      person: person
        ? {
            ...brief(person),
            positionTitle: person.positionId ? (ctx.positions.get(person.positionId) ?? null) : null,
            teamName: person.teamId ? (ctx.teams.get(person.teamId) ?? null) : null,
          }
        : null,
      leader: brief(leader),
      startDate: period.startDate,
      day: Math.min(Math.max(dayOf(period.startDate, today), 0), lastDay),
      lastDay,
      endsOn: dueOn(period.startDate, lastDay),
      status: period.status,
      current: current
        ? {
            day: current.day,
            dueOn: current.dueOn,
            status: current.status,
            held: !released.person && beforeReading.has(current.status),
          }
        : null,
      risk: latest ? (readings.get(latest.id)?.risk ?? null) : null,
      waitingDecision: waiting.length > 0,
      overdue: waiting.some((checkpoint) => checkpoint.dueOn < today),
    }
  }

  async list(viewer: Viewer, filter: { status: 'open' | 'all'; scope?: 'all' | 'team' }) {
    const lines = await this.deps.core.reportingLines()
    const periods = (await this.deps.store.periods(filter.status === 'open' ? { open: true } : {})).filter(
      (period) =>
        canReadAssessment(viewer, period.personId, lines) &&
        (filter.scope !== 'team' || isLeaderOf(viewer.personId, period.personId, lines)),
    )
    const [checkpoints, ctx, released] = await Promise.all([
      this.deps.store.checkpoints(periods.map((period) => period.id)),
      this.people(),
      this.released(),
    ])
    const reader: Reader = { personId: viewer.personId, purpose: 'probation_list' }
    return Promise.all(
      periods.map(async (period) => {
        const own = checkpoints.filter((checkpoint) => checkpoint.periodId === period.id)
        const latest = [...own].reverse().find((checkpoint) => checkpoint.reading !== null)
        const readings = await this.openReadings(reader, period, latest ? [latest] : [])
        return this.summary(period, own, readings, ctx, released)
      }),
    )
  }

  async datesOf(personIds: readonly string[]) {
    const wanted = new Set(personIds)
    const latest = new Map<string, PeriodRow>()
    if (wanted.size > 0) {
      for (const period of await this.deps.store.periods()) {
        if (!wanted.has(period.personId) || period.status === 'cancelled') continue
        const known = latest.get(period.personId)
        if (!known || period.createdAt > known.createdAt) latest.set(period.personId, period)
      }
    }
    const checkpoints = await this.deps.store.checkpoints([...latest.values()].map((period) => period.id))
    const [checkins, released] = await Promise.all([
      this.deps.store.checkins(checkpoints.map((checkpoint) => checkpoint.id)),
      this.released(),
    ])
    const answered = new Set(
      checkins.filter((item) => item.answeredAt).map((item) => `${item.checkpointId}:${item.respondent}`),
    )
    return new Map(
      [...latest].map(([personId, period]) => [
        personId,
        {
          id: period.id,
          conversations: checkpoints
            .filter((checkpoint) => checkpoint.periodId === period.id)
            .map(({ id, day, dueOn: due, status }) => ({
              day,
              dueOn: due,
              status,
              held: !released.person && beforeReading.has(status),
              personAnswered: answered.has(`${id}:person`),
              leaderAnswered: answered.has(`${id}:leader`),
            })),
        },
      ]),
    )
  }

  async detail(viewer: Viewer, id: string) {
    const period = await this.requirePeriod(viewer, id, 'probation_detail')
    const reader: Reader = { personId: viewer.personId, purpose: 'probation_detail' }
    const [checkpoints, ctx, released] = await Promise.all([
      this.deps.store.checkpoints([period.id]),
      this.people(),
      this.released(),
    ])
    const checkins = await this.deps.store.checkins(checkpoints.map((checkpoint) => checkpoint.id))
    const [readings, answers, notes, hiring, activity] = await Promise.all([
      this.openReadings(reader, period, checkpoints),
      this.deps.vault.read(
        reader,
        checkins.map((checkin) => ({ ...this.answerRef(period, checkin), sealed: checkin.answer })),
      ),
      this.deps.vault.read(
        reader,
        checkpoints.map((checkpoint) => ({
          ...this.noteRef(period, checkpoint),
          sealed: checkpoint.decisionNote,
        })),
      ),
      period.applicationId ? this.deps.hiring.evidence(period.applicationId) : Promise.resolve(undefined),
      this.deps.activity.activityOf(period.personId, period.startDate),
    ])
    const lines = await this.deps.core.reportingLines()
    const open = period.status === 'open'
    return {
      ...this.summary(period, checkpoints, readings, ctx, released),
      source: period.source,
      partner: brief(period.partnerId ? ctx.byId.get(period.partnerId) : undefined),
      closedAt: period.closedAt,
      cancelReason: period.cancelReason,
      hiring: hiring ?? null,
      activity,
      canDecide: open && canReadAssessment(viewer, period.personId, lines),
      canCancel: open && viewer.roles.includes('people_team'),
      checkpoints: checkpoints.map((checkpoint, index) => ({
        id: checkpoint.id,
        day: checkpoint.day,
        askOn: checkpoint.askOn,
        readOn: checkpoint.readOn,
        dueOn: checkpoint.dueOn,
        status: checkpoint.status,
        held: !released.person && beforeReading.has(checkpoint.status),
        checkins: checkins
          .map((checkin, position) => ({ checkin, answer: answers[position] ?? null }))
          .filter(({ checkin }) => checkin.checkpointId === checkpoint.id)
          .filter(({ checkin }) => checkin.askedAt || checkin.respondent === 'person' || released.leader)
          .map(({ checkin, answer }) => ({
            respondent: checkin.respondent,
            person: brief(ctx.byId.get(checkin.respondentId)),
            askedAt: checkin.askedAt,
            answeredAt: checkin.answeredAt,
            answer,
          })),
        reading: readings.get(checkpoint.id) ?? null,
        readAt: checkpoint.readAt,
        decision: checkpoint.decision,
        decisionNote: notes[index] ?? null,
        decidedBy: brief(checkpoint.decidedBy ? ctx.byId.get(checkpoint.decidedBy) : undefined),
        decidedAt: checkpoint.decidedAt,
        calledAt: checkpoint.calledAt,
        overdueCalledAt: checkpoint.overdueCalledAt,
      })),
    }
  }

  lastReading(viewer: Viewer, personId: string) {
    return this.readingFor({ personId: viewer.personId, purpose: 'hiring_comparison' }, personId)
  }

  async readingStamp(personId: string): Promise<string[]> {
    const period = await this.deps.store.latestOfPerson(personId)
    if (!period) return []
    return (await this.deps.store.checkpoints([period.id])).flatMap((checkpoint) =>
      checkpoint.reading === null ? [] : [`${checkpoint.id}:${checkpoint.readAt}`],
    )
  }

  async readingFor(reader: Reader, personId: string) {
    const period = await this.deps.store.latestOfPerson(personId)
    if (!period) return null
    const checkpoints = await this.deps.store.checkpoints([period.id])
    const latest = checkpoints.filter((checkpoint) => checkpoint.reading !== null).at(-1)
    const readings = await this.openReadings(reader, period, latest ? [latest] : [])
    return {
      id: period.id,
      status: period.status,
      startDate: period.startDate,
      reading: latest ? (readings.get(latest.id) ?? null) : null,
      day: latest?.day ?? null,
      readAt: latest?.readAt ?? null,
      decision: latest?.decision ?? null,
    }
  }

  async candidates(viewer: Viewer) {
    this.requirePeopleTeam(viewer)
    const today = this.today()
    const [ctx, periods] = await Promise.all([this.people(), this.deps.store.periods()])
    const followed = new Set(periods.map((period) => period.personId))
    return [...ctx.byId.values()]
      .flatMap((person) => {
        const startDate = person.startDate
        if (!startDate || startDate > today || followed.has(person.id)) return []
        if (person.status !== 'active' && person.status !== 'onboarding') return []
        const plan = schedule(startDate, DEFAULT_CHECKPOINTS, today)
        const next = plan.find((checkpoint) => checkpoint.status !== 'missed')
        if (!next) return []
        const leader = person.leaderId ? ctx.byId.get(person.leaderId) : undefined
        return [
          {
            person: {
              ...brief(person),
              positionTitle: person.positionId ? (ctx.positions.get(person.positionId) ?? null) : null,
              teamName: person.teamId ? (ctx.teams.get(person.teamId) ?? null) : null,
            },
            leader: brief(leader),
            startDate,
            day: dayOf(startDate, today),
            nextCheckpoint: { day: next.day, dueOn: next.dueOn },
          },
        ]
      })
      .sort((a, b) => b.startDate.localeCompare(a.startDate) || a.person.name.localeCompare(b.person.name))
  }

  async start(viewer: Viewer, raw: unknown) {
    this.requirePeopleTeam(viewer)
    const input = startInputSchema.parse(raw)
    const person = await this.deps.core.getPerson(input.personId)
    if (!person || person.status === 'offboarded') throw new ProbationError('not_found', 'person not found')
    const startDate = input.startDate ?? person.startDate
    if (!startDate) throw new ProbationError('invalid_input', 'the person has no start date')
    const opened = await this.open({ person, startDate, source: 'people_team', startedBy: viewer.personId })
    if (opened === 'over') throw new ProbationError('invalid_state', 'the probation period is already over')
    if (opened === 'exists')
      throw new ProbationError('invalid_state', 'the person already has an open probation')
    return this.detail(viewer, opened.id)
  }

  async decide(viewer: Viewer, id: string, day: number, raw: unknown) {
    const input = decisionInputSchema.parse(raw)
    const period = await this.requirePeriod(viewer, id, 'probation_decision')
    if (period.status !== 'open') throw new ProbationError('invalid_state', 'the probation is closed')
    const checkpoints = await this.deps.store.checkpoints([period.id])
    const checkpoint = checkpoints.find((candidate) => candidate.day === day)
    if (!checkpoint) throw new ProbationError('not_found', 'checkpoint not found')
    if (checkpoint.status !== 'asking' && checkpoint.status !== 'ready') {
      throw new ProbationError('invalid_state', 'the checkpoint is not waiting for a decision')
    }
    const note = input.note ? await this.deps.vault.seal(this.noteRef(period, checkpoint), input.note) : null
    const decided = await this.deps.store.decide(checkpoint.id, {
      decision: input.decision,
      note,
      decidedBy: viewer.personId,
    })
    if (!decided) throw new ProbationError('invalid_state', 'the checkpoint is not waiting for a decision')
    if (input.decision === 'end') {
      await this.deps.store.closePeriod(period.id, 'ended')
      await this.callPartner(period, checkpoint, 'end')
    } else {
      const rest = checkpoints.filter((candidate) => candidate.id !== checkpoint.id)
      if (rest.every((candidate) => !openCheckpoint.has(candidate.status))) {
        await this.deps.store.closePeriod(period.id, 'confirmed')
      }
    }
    return this.detail(viewer, period.id)
  }

  async cancel(viewer: Viewer, id: string, raw: unknown) {
    this.requirePeopleTeam(viewer)
    const input = cancelInputSchema.parse(raw)
    const period = await this.requirePeriod(viewer, id, 'probation_cancel')
    if (!(await this.deps.store.closePeriod(period.id, 'cancelled', input.reason))) {
      throw new ProbationError('invalid_state', 'the probation is closed')
    }
    return this.detail(viewer, period.id)
  }
}
