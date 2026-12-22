import { randomUUID } from 'node:crypto'
import type { AgentActionLog } from '../agents/actions.js'
import { type ModelGateway, ModelGatewayError } from '../agents/gateway.js'
import { isLeaderOf, type ReportingLines } from '../core/org.js'
import { canReadDevelopmentSummary } from '../core/policy.js'
import type { CoreStore } from '../core/store.js'
import type { Person, Viewer } from '../core/types.js'
import { localDate } from '../flows/engine.js'
import type { ReviewEvidenceSource } from '../reviews/performance/service.js'
import type { Reader } from '../security/audit.js'
import type { FieldVault, SealedRef } from '../security/vault.js'
import type { SlackDirect } from '../slack/web-api.js'
import { AGENT, draftPlan, type MentorCandidate } from './drafter.js'
import {
  actionDoneInputSchema,
  addDays,
  aiWrittenFields,
  CHECK_IN_DAYS,
  contentSchema,
  overdueActions,
  type PlanContent,
  type PlanDraft,
  progressOf,
  requestInputSchema,
  shortDate,
  stalledReason,
} from './model.js'
import type { DevelopmentStore, PlanRow } from './store.js'

export const planScopes = ['all', 'team'] as const
export type PlanScope = (typeof planScopes)[number]
export type DevelopmentErrorCode = 'not_found' | 'forbidden' | 'invalid_state' | 'invalid_input'

export class DevelopmentError extends Error {
  constructor(
    readonly code: DevelopmentErrorCode,
    message: string,
  ) {
    super(message)
    this.name = 'DevelopmentError'
  }
}

export type TrackCatalog = { catalog(): Promise<{ id: string; title: string }[]> }

export type DevelopmentDeps = {
  store: DevelopmentStore
  core: CoreStore
  vault: FieldVault
  gateway: ModelGateway
  actions: AgentActionLog
  evidence: ReviewEvidenceSource
  tracks: TrackCatalog
  slack?: { direct: SlackDirect } | null
  baseUrl: string
  now?: () => Date
  timeZone?: string
}

const DRAFT_FIELD = 'development_plan_draft'
const CONTENT_FIELD = 'development_plan_content'
const MAX_DRAFT_ATTEMPTS = 3
const EVIDENCE_DAYS = 365
const MENTOR_MIN_DAYS = 365
const MAX_CANDIDATES = 40
const workingStatuses = new Set<Person['status']>(['onboarding', 'active', 'on_leave'])

const shortError = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 300)

const brief = (person: Person | undefined) =>
  person ? { id: person.id, name: person.name, preferredName: person.preferredName } : null

const firstName = (person: Person) =>
  (person.preferredName ?? person.name).trim().split(/\s+/)[0] ?? person.name

const plural = (count: number, one: string, many: string) => (count === 1 ? `1 ${one}` : `${count} ${many}`)

export class DevelopmentService {
  private readonly now: () => Date
  readonly timeZone: string
  private ticking: Promise<void> | null = null
  private ticker: NodeJS.Timeout | null = null

  constructor(private readonly deps: DevelopmentDeps) {
    this.now = deps.now ?? (() => new Date())
    this.timeZone = deps.timeZone ?? 'America/Sao_Paulo'
  }

  today(): string {
    return localDate(this.now(), this.timeZone)
  }

  private ref(plan: Pick<PlanRow, 'id' | 'personId'>, field: string): SealedRef {
    return { subject: { kind: 'person', id: plan.personId }, field, tier: 'development', scope: plan.id }
  }

  private async openJson<T>(reader: Reader, plan: PlanRow, field: string, sealed: string | null) {
    if (!sealed) return null
    const value = await this.deps.vault.readOne(reader, { ...this.ref(plan, field), sealed })
    return value ? (JSON.parse(value) as T) : null
  }

  private async seal(plan: PlanRow, field: string, value: unknown) {
    return this.deps.vault.seal(this.ref(plan, field), JSON.stringify(value))
  }

  private async context() {
    const [people, positions, teams, lines] = await Promise.all([
      this.deps.core.listPeople(),
      this.deps.core.listPositions(),
      this.deps.core.listTeams(),
      this.deps.core.reportingLines(),
    ])
    return {
      byId: new Map(people.map((person) => [person.id, person])),
      positions: new Map(positions.map((position) => [position.id, position.title])),
      teams: new Map(teams.map((team) => [team.id, team.name])),
      lines,
    }
  }

  private personView(person: Person | undefined, ctx: Awaited<ReturnType<DevelopmentService['context']>>) {
    if (!person) return null
    return {
      ...brief(person),
      positionTitle: person.positionId ? (ctx.positions.get(person.positionId) ?? null) : null,
      teamName: person.teamId ? (ctx.teams.get(person.teamId) ?? null) : null,
    }
  }

  private isPeopleTeam(viewer: Viewer) {
    return viewer.roles.includes('people_team')
  }

  private canRead(viewer: Viewer, plan: PlanRow, lines: ReportingLines): boolean {
    if (plan.personId === viewer.personId) return plan.status === 'active' || plan.status === 'closed'
    return canReadDevelopmentSummary(viewer, plan.personId, lines)
  }

  private isLeader(viewer: Viewer, plan: PlanRow, lines: ReportingLines): boolean {
    if (plan.personId === viewer.personId) return false
    return plan.leaderId === viewer.personId || isLeaderOf(viewer.personId, plan.personId, lines)
  }

  private summary(plan: PlanRow, ctx: Awaited<ReturnType<DevelopmentService['context']>>, today: string) {
    return {
      id: plan.id,
      person: this.personView(ctx.byId.get(plan.personId), ctx),
      leader: brief(plan.leaderId ? ctx.byId.get(plan.leaderId) : undefined),
      source: plan.source,
      status: plan.status,
      actionsTotal: plan.actionsTotal,
      actionsDone: plan.actionsDone,
      nextDueOn: plan.nextDueOn,
      nextCheckInOn: plan.nextCheckInOn,
      lastCheckInAt: plan.lastCheckInAt,
      draftedAt: plan.draftedAt,
      approvedAt: plan.approvedAt,
      closedAt: plan.closedAt,
      stalled: stalledReason(plan, today),
    }
  }

  async plans(viewer: Viewer, scope: PlanScope = 'all') {
    const ctx = await this.context()
    const today = this.today()
    const visible = (plan: PlanRow) =>
      scope === 'team' ? this.isLeader(viewer, plan, ctx.lines) : this.canRead(viewer, plan, ctx.lines)
    return (await this.deps.store.plans())
      .filter((plan) => plan.personId !== viewer.personId && visible(plan))
      .map((plan) => this.summary(plan, ctx, today))
  }

  async requestable(viewer: Viewer, scope: PlanScope = 'all') {
    const [ctx, plans] = await Promise.all([this.context(), this.deps.store.plans()])
    const open = new Set(plans.filter((plan) => plan.status !== 'closed').map((plan) => plan.personId))
    const everyone = scope === 'all' && this.isPeopleTeam(viewer)
    return [...ctx.byId.values()]
      .filter(
        (person) =>
          person.id !== viewer.personId &&
          workingStatuses.has(person.status) &&
          !open.has(person.id) &&
          (everyone || isLeaderOf(viewer.personId, person.id, ctx.lines)),
      )
      .map((person) => this.personView(person, ctx))
      .filter((person) => person !== null)
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
  }

  async request(viewer: Viewer, raw: unknown) {
    const { personId } = requestInputSchema.parse(raw)
    const [person, lines] = await Promise.all([
      this.deps.core.getPerson(personId),
      this.deps.core.reportingLines(),
    ])
    if (!person || !workingStatuses.has(person.status))
      throw new DevelopmentError('not_found', 'person not found')
    if (
      personId === viewer.personId ||
      !(this.isPeopleTeam(viewer) || isLeaderOf(viewer.personId, personId, lines))
    )
      throw new DevelopmentError(
        'forbidden',
        'only the leaders of the person or the people team ask for a plan',
      )
    const plan = await this.deps.store.create({
      id: randomUUID(),
      personId,
      leaderId: person.leaderId,
      source: 'request',
      sourceRef: null,
      createdBy: viewer.personId,
    })
    if (!plan) throw new DevelopmentError('invalid_state', 'the person already has an open plan')
    this.draftSoon()
    return this.plan(viewer, plan.id)
  }

  async startFromReview(personId: string, reviewRef: string | null): Promise<PlanRow | undefined> {
    const person = await this.deps.core.getPerson(personId)
    if (!person || !workingStatuses.has(person.status)) return undefined
    return this.deps.store.create({
      id: randomUUID(),
      personId,
      leaderId: person.leaderId,
      source: 'review',
      sourceRef: reviewRef,
      createdBy: null,
    })
  }

  listen(events: CoreStore['events']): void {
    events.on('timeline.appended', (event) => {
      if (event.type !== 'review_signed') return
      this.startFromReview(event.personId, event.ref).catch((error: unknown) =>
        console.error('development plan start failed', shortError(error)),
      )
    })
    events.on('person.offboarded', (person) => {
      this.deps.store
        .ofPerson(person.id)
        .then(async (plans) => {
          for (const plan of plans.filter((candidate) => candidate.status !== 'closed'))
            await this.deps.store.close(plan.id, person.id)
        })
        .catch((error: unknown) => console.error('development plan close failed', shortError(error)))
    })
  }

  private async requirePlan(viewer: Viewer, id: string, purpose: string) {
    const plan = await this.deps.store.plan(id)
    if (!plan) throw new DevelopmentError('not_found', 'plan not found')
    const lines = await this.deps.core.reportingLines()
    if (!this.canRead(viewer, plan, lines)) {
      await this.deps.vault.denied(
        { personId: viewer.personId, purpose },
        { subject: { kind: 'person', id: plan.personId }, field: CONTENT_FIELD, tier: 'development' },
      )
      throw new DevelopmentError('forbidden', 'the viewer does not read this plan')
    }
    return { plan, lines }
  }

  async plan(viewer: Viewer, id: string, scope: PlanScope = 'all') {
    const { plan, lines } = await this.requirePlan(viewer, id, 'development_plan')
    if (scope === 'team' && !this.isLeader(viewer, plan, lines))
      throw new DevelopmentError('not_found', 'plan not found in the team')
    const ctx = await this.context()
    const reader: Reader = { personId: viewer.personId, purpose: 'development_plan' }
    const self = plan.personId === viewer.personId
    const [draft, content] = await Promise.all([
      self ? Promise.resolve(null) : this.openJson<PlanDraft>(reader, plan, DRAFT_FIELD, plan.draft),
      this.openJson<PlanContent>(reader, plan, CONTENT_FIELD, plan.content),
    ])
    const leader = this.isLeader(viewer, plan, lines)
    const editable = plan.status === 'to_approve' || plan.status === 'active'
    const tracks = await this.deps.tracks.catalog()
    const named = (personId: string | null) => (personId ? brief(ctx.byId.get(personId)) : null)
    return {
      ...this.summary(plan, ctx, this.today()),
      content: content
        ? {
            goals: content.goals.map((goal) => ({
              ...goal,
              evidence: draft?.goals.find((candidate) => candidate.key === goal.key)?.evidence ?? [],
              actions: goal.actions.map((action) => ({
                ...action,
                trackTitle: action.trackId
                  ? (tracks.find((track) => track.id === action.trackId)?.title ?? null)
                  : null,
                mentor: named(action.mentorId),
              })),
            })),
          }
        : null,
      aiWritten:
        plan.status === 'to_approve' && !self && content ? aiWrittenFields(draft?.written, content) : [],
      mentorSuggestion:
        draft?.mentor && !self ? { person: named(draft.mentor.personId), reason: draft.mentor.reason } : null,
      approvedBy: named(plan.approvedBy),
      canEdit: editable && leader,
      canApprove: plan.status === 'to_approve' && leader,
      canMarkActions: plan.status === 'active' && (self || leader),
      canClose:
        plan.status !== 'closed' && plan.status !== 'drafting' && (leader || this.isPeopleTeam(viewer)),
    }
  }

  async aims(personId: string): Promise<string[]> {
    const reader: Reader = { agent: 'recruiting', purpose: 'internal_match' }
    const plans = (await this.deps.store.ofPerson(personId)).filter((plan) => plan.status === 'active')
    const titles: string[] = []
    for (const plan of plans) {
      const content = await this.openJson<PlanContent>(reader, plan, CONTENT_FIELD, plan.content)
      for (const goal of content?.goals ?? []) titles.push(goal.title)
    }
    return titles
  }

  async mine(viewer: Viewer) {
    const plans = (await this.deps.store.ofPerson(viewer.personId)).filter(
      (plan) => plan.status === 'active' || plan.status === 'closed',
    )
    return Promise.all(plans.map((plan) => this.plan(viewer, plan.id)))
  }

  private async requireLeader(viewer: Viewer, id: string, purpose: string) {
    const found = await this.requirePlan(viewer, id, purpose)
    if (!this.isLeader(viewer, found.plan, found.lines))
      throw new DevelopmentError('forbidden', 'only the leaders of the person change the plan')
    return found
  }

  async edit(viewer: Viewer, id: string, raw: unknown) {
    const content = contentSchema.parse(raw)
    const { plan } = await this.requireLeader(viewer, id, 'development_plan_edit')
    if (plan.status !== 'to_approve' && plan.status !== 'active')
      throw new DevelopmentError('invalid_state', 'the plan is not open for changes')
    const reader: Reader = { personId: viewer.personId, purpose: 'development_plan_edit' }
    const current = await this.openJson<PlanContent>(reader, plan, CONTENT_FIELD, plan.content)
    const doneAt = new Map(
      (current?.goals ?? []).flatMap((goal) => goal.actions.map((action) => [action.key, action.doneAt])),
    )
    const kept: PlanContent = {
      goals: content.goals.map((goal) => ({
        ...goal,
        actions: goal.actions.map((action) => ({ ...action, doneAt: doneAt.get(action.key) ?? null })),
      })),
    }
    const sealed = await this.seal(plan, CONTENT_FIELD, kept)
    if (!(await this.deps.store.saveContent(plan.id, sealed, progressOf(kept))))
      throw new DevelopmentError('invalid_state', 'the plan is not open for changes')
    return this.plan(viewer, id)
  }

  async approve(viewer: Viewer, id: string) {
    const { plan } = await this.requireLeader(viewer, id, 'development_plan_approve')
    if (plan.status !== 'to_approve' || !plan.content)
      throw new DevelopmentError('invalid_state', 'the plan is not waiting for the leader')
    if (!(await this.deps.store.approve(plan.id, viewer.personId, addDays(this.today(), CHECK_IN_DAYS))))
      throw new DevelopmentError('invalid_state', 'the plan is not waiting for the leader')
    await this.tellPersonApproved(plan)
    return this.plan(viewer, id)
  }

  async markAction(viewer: Viewer, id: string, actionKey: string, raw: unknown) {
    const { done } = actionDoneInputSchema.parse(raw)
    const { plan, lines } = await this.requirePlan(viewer, id, 'development_plan_action')
    if (plan.personId !== viewer.personId && !this.isLeader(viewer, plan, lines))
      throw new DevelopmentError('forbidden', 'only the person and the leaders mark actions')
    if (plan.status !== 'active') throw new DevelopmentError('invalid_state', 'the plan is not active')
    const reader: Reader = { personId: viewer.personId, purpose: 'development_plan_action' }
    const content = await this.openJson<PlanContent>(reader, plan, CONTENT_FIELD, plan.content)
    if (!content?.goals.some((goal) => goal.actions.some((action) => action.key === actionKey)))
      throw new DevelopmentError('not_found', 'action not found')
    const at = this.now().toISOString()
    const next: PlanContent = {
      goals: content.goals.map((goal) => ({
        ...goal,
        actions: goal.actions.map((action) =>
          action.key === actionKey ? { ...action, doneAt: done ? (action.doneAt ?? at) : null } : action,
        ),
      })),
    }
    const sealed = await this.seal(plan, CONTENT_FIELD, next)
    if (!(await this.deps.store.saveContent(plan.id, sealed, progressOf(next))))
      throw new DevelopmentError('invalid_state', 'the plan is not active')
    return this.plan(viewer, id)
  }

  async close(viewer: Viewer, id: string) {
    const { plan, lines } = await this.requirePlan(viewer, id, 'development_plan_close')
    if (!this.isLeader(viewer, plan, lines) && !this.isPeopleTeam(viewer))
      throw new DevelopmentError('forbidden', 'only the leaders or the people team close the plan')
    if (plan.status === 'drafting' || !(await this.deps.store.close(plan.id, viewer.personId)))
      throw new DevelopmentError('invalid_state', 'the plan cannot be closed now')
    return this.plan(viewer, id)
  }

  tick(): Promise<void> {
    if (!this.ticking)
      this.ticking = this.runTick().finally(() => {
        this.ticking = null
      })
    return this.ticking
  }

  private async runTick(): Promise<void> {
    for (const plan of await this.deps.store.drafting(20)) {
      await this.draft(plan).catch((error: unknown) =>
        console.error(`development plan draft ${plan.id} failed`, shortError(error)),
      )
    }
    for (const plan of await this.deps.store.toNotify()) {
      if (await this.deps.store.markLeaderNotified(plan.id)) await this.tellLeaderDraft(plan)
    }
    const today = this.today()
    for (const plan of await this.deps.store.dueForCheckIn(today)) {
      if (await this.deps.store.checkedIn(plan.id, addDays(today, CHECK_IN_DAYS), plan.nextCheckInOn))
        await this.checkIn(plan, today)
    }
  }

  private draftSoon(): void {
    const running = this.ticking
    setImmediate(() => {
      const next = running ? running.then(() => this.tick()) : this.tick()
      next.catch((error: unknown) => console.error('development tick failed', shortError(error)))
    })
  }

  startTicker(intervalMs = 5 * 60 * 1000): void {
    if (this.ticker) return
    this.ticker = setInterval(() => {
      this.tick().catch((error: unknown) => console.error('development tick failed', shortError(error)))
    }, intervalMs)
    this.ticker.unref()
  }

  stopTicker(): void {
    if (this.ticker) clearInterval(this.ticker)
    this.ticker = null
  }

  private async candidates(person: Person, today: string): Promise<MentorCandidate[]> {
    const ctx = await this.context()
    const cutoff = addDays(today, -MENTOR_MIN_DAYS)
    const eligible = [...ctx.byId.values()].filter(
      (candidate) =>
        candidate.id !== person.id &&
        candidate.id !== person.leaderId &&
        candidate.status === 'active' &&
        candidate.startDate !== null &&
        candidate.startDate <= cutoff,
    )
    const sameTeam = eligible.filter((candidate) => candidate.teamId && candidate.teamId === person.teamId)
    const others = eligible.filter((candidate) => !sameTeam.includes(candidate))
    return [...sameTeam, ...others].slice(0, MAX_CANDIDATES).map((candidate) => ({
      id: candidate.id,
      name: candidate.preferredName ?? candidate.name,
      role: candidate.positionId ? (ctx.positions.get(candidate.positionId) ?? null) : null,
      team: candidate.teamId ? (ctx.teams.get(candidate.teamId) ?? null) : null,
    }))
  }

  private async draft(plan: PlanRow): Promise<void> {
    const attempts = await this.deps.store.countDraftAttempt(plan.id)
    const person = await this.deps.core.getPerson(plan.personId)
    if (!person) return
    const today = this.today()
    let result: { content: PlanContent; draft: PlanDraft } | null = null
    try {
      const reader: Reader = { agent: AGENT, purpose: 'development_plan_draft' }
      const [evidence, positions, tracks, candidates] = await Promise.all([
        this.deps.evidence.reviewEvidenceOf(reader, person.id, addDays(today, -EVIDENCE_DAYS), today),
        this.deps.core.listPositions(),
        this.deps.tracks.catalog(),
        this.candidates(person, today),
      ])
      const tenureDays = person.startDate
        ? Math.max(0, Math.round((Date.parse(today) - Date.parse(person.startDate)) / 86_400_000))
        : null
      result = await draftPlan(this.deps.gateway, this.deps.actions, {
        subjectRef: `development_plan:${plan.id}`,
        today,
        role: positions.find((position) => position.id === person.positionId)?.title ?? null,
        tenureDays,
        evidence,
        tracks,
        candidates,
      })
    } catch (error) {
      const off = error instanceof ModelGatewayError && error.code === 'not_configured'
      if (!off && attempts < MAX_DRAFT_ATTEMPTS) {
        console.error(`development plan draft ${plan.id} failed`, shortError(error))
        return
      }
    }
    const content: PlanContent = result?.content ?? {
      goals: [
        {
          key: 'goal_1',
          title: 'Objetivo a definir',
          why: 'A IA não conseguiu rascunhar este PDI. A liderança escreve os objetivos com a pessoa.',
          actions: [
            {
              key: 'action_1_1',
              kind: 'practice',
              title: 'Combinar os objetivos na próxima 1:1',
              detail: '',
              dueOn: addDays(today, 14),
              trackId: null,
              mentorId: null,
              doneAt: null,
            },
          ],
        },
      ],
    }
    await this.deps.store.saveDraft(
      plan.id,
      result ? await this.seal(plan, DRAFT_FIELD, result.draft) : null,
      await this.seal(plan, CONTENT_FIELD, content),
      progressOf(content),
    )
  }

  private url(plan: PlanRow) {
    return `${this.deps.baseUrl.replace(/\/$/, '')}/development/plans/${plan.id}`
  }

  private async tell(personId: string | null, text: (person: Person) => string): Promise<void> {
    const { slack, core } = this.deps
    if (!slack || !personId) return
    try {
      const person = await core.getPerson(personId)
      if (!person || person.status === 'offboarded') return
      const userId = await slack.direct.userByEmail(person.workEmail.toLowerCase())
      if (!userId) return
      await slack.direct.direct(userId, { text: text(person) })
    } catch (error) {
      console.error(`development plan message to ${personId} not sent`, shortError(error))
    }
  }

  private async nameOf(personId: string) {
    const person = await this.deps.core.getPerson(personId)
    return person ? firstName(person) : 'a pessoa'
  }

  private async tellLeaderDraft(plan: PlanRow): Promise<void> {
    const name = await this.nameOf(plan.personId)
    await this.tell(
      plan.leaderId,
      (leader) =>
        `Oi, ${firstName(leader)}! Rascunhei o PDI de ${name} a partir da avaliação e das conversas do último ano. Ajuste o que quiser e aprove para ${name} ver: <${this.url(plan)}|abrir na Colmeia>.`,
    )
  }

  private async tellPersonApproved(plan: PlanRow): Promise<void> {
    await this.tell(
      plan.personId,
      (person) =>
        `Oi, ${firstName(person)}! Seu PDI está pronto, combinado com a sua liderança. Todo mês eu passo aqui para ver como estão as ações: <${this.url(plan)}|ver o PDI>.`,
    )
  }

  private async checkIn(plan: PlanRow, today: string): Promise<void> {
    const reader: Reader = { agent: AGENT, purpose: 'development_plan_check_in' }
    const content = await this.openJson<PlanContent>(reader, plan, CONTENT_FIELD, plan.content)
    if (!content) return
    const open = content.goals.flatMap((goal) => goal.actions).filter((action) => !action.doneAt)
    if (open.length === 0) return
    const overdue = overdueActions(content, today)
    const list = open
      .slice(0, 5)
      .map((action) => `• ${action.title} (até ${shortDate(action.dueOn)})`)
      .join('\n')
    await this.tell(
      plan.personId,
      (person) =>
        `Oi, ${firstName(person)}! Passando no seu PDI do mês. Faltam ${plural(open.length, 'ação', 'ações')}:\n${list}\nMarque o que já fez ou leve o que travou para a próxima 1:1: <${this.url(plan)}|abrir o PDI>.`,
    )
    if (overdue.length === 0) return
    const name = await this.nameOf(plan.personId)
    await this.tell(
      plan.leaderId,
      (leader) =>
        `Oi, ${firstName(leader)}! O PDI de ${name} tem ${plural(overdue.length, 'ação atrasada', 'ações atrasadas')}. Vale conversar na próxima 1:1 e ajustar as datas se for o caso: <${this.url(plan)}|abrir o PDI>.`,
    )
  }
}
