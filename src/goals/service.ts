import { randomUUID } from 'node:crypto'
import type { AgentActionLog } from '../agents/actions.js'
import { type ModelGateway, ModelGatewayError } from '../agents/gateway.js'
import { directReports, isLeaderOf, type ReportingLines } from '../core/org.js'
import type { CoreStore } from '../core/store.js'
import type { Person, Team, Viewer } from '../core/types.js'
import { localDate } from '../flows/engine.js'
import type { ReviewEvidenceSource } from '../reviews/performance/service.js'
import type { Reader } from '../security/audit.js'
import type { SlackDirect } from '../slack/web-api.js'
import { AGENT, draftTeamGoals, type LeaderAgreement } from './drafter.js'
import {
  addDays,
  aiWrittenFields,
  alertMessage,
  alertReason,
  alertWhy,
  decideInputSchema,
  elapsedShare,
  finishInputSchema,
  type GoalEvidence,
  type GoalText,
  goalTextSchema,
  newGoalInputSchema,
  openCycleInputSchema,
  projectedProgress,
  progressNote,
  proposeCycle,
  shortDate,
  UPDATE_EVERY_DAYS,
  updateInputSchema,
} from './model.js'
import type { AlertRow, CycleRow, GoalRow, GoalStore } from './store.js'

export type GoalsErrorCode = 'not_found' | 'forbidden' | 'invalid_state' | 'invalid_input'

export class GoalsError extends Error {
  constructor(
    readonly code: GoalsErrorCode,
    message: string,
  ) {
    super(message)
    this.name = 'GoalsError'
  }
}

export type GoalsDeps = {
  store: GoalStore
  core: CoreStore
  gateway: ModelGateway
  actions: AgentActionLog
  evidence: Pick<ReviewEvidenceSource, 'reviewEvidenceOf'>
  slack?: { direct: SlackDirect } | null
  baseUrl: string
  now?: () => Date
  timeZone?: string
}

const MAX_DRAFT_ATTEMPTS = 3
const AGREEMENT_DAYS = 120
const ALERT_QUIET_DAYS = 14
const workingStatuses = new Set<Person['status']>(['onboarding', 'active', 'on_leave'])
const openStatuses = new Set<GoalRow['status']>(['drafting', 'to_approve'])

const shortError = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 300)

const brief = (person: Person | undefined) =>
  person ? { id: person.id, name: person.name, preferredName: person.preferredName } : null

const firstName = (person: Person) =>
  (person.preferredName ?? person.name).trim().split(/\s+/)[0] ?? person.name

export function managesGoals(viewer: Viewer): boolean {
  return viewer.roles.includes('people_team') || viewer.roles.includes('admin')
}

type Context = {
  byId: Map<string, Person>
  teams: Map<string, Team>
  lines: ReportingLines
}

export class GoalsService {
  private readonly now: () => Date
  readonly timeZone: string
  private ticking = false
  private ticker: NodeJS.Timeout | null = null

  constructor(private readonly deps: GoalsDeps) {
    this.now = deps.now ?? (() => new Date())
    this.timeZone = deps.timeZone ?? 'America/Sao_Paulo'
  }

  today(): string {
    return localDate(this.now(), this.timeZone)
  }

  private async context(): Promise<Context> {
    const [people, teams, lines] = await Promise.all([
      this.deps.core.listPeople(),
      this.deps.core.listTeams(),
      this.deps.core.reportingLines(),
    ])
    return {
      byId: new Map(people.map((person) => [person.id, person])),
      teams: new Map(teams.map((team) => [team.id, team])),
      lines,
    }
  }

  private isApprover(viewer: Viewer, goal: GoalRow, lines: ReportingLines): boolean {
    if (goal.approverId === viewer.personId) return true
    if (goal.personId)
      return goal.personId !== viewer.personId && isLeaderOf(viewer.personId, goal.personId, lines)
    return goal.approverId !== null && isLeaderOf(viewer.personId, goal.approverId, lines)
  }

  private canRead(viewer: Viewer, goal: GoalRow, lines: ReportingLines): boolean {
    if (managesGoals(viewer) || this.isApprover(viewer, goal, lines)) return true
    if (openStatuses.has(goal.status)) return false
    if (goal.teamId) return true
    return goal.personId === viewer.personId
  }

  private alertLeaderOf(goal: GoalRow, ctx: Context): string | null {
    if (goal.personId) return goal.approverId ?? ctx.byId.get(goal.personId)?.leaderId ?? null
    return ctx.byId.get(goal.ownerId)?.leaderId ?? null
  }

  private goalView(viewer: Viewer, goal: GoalRow, cycle: CycleRow, ctx: Context) {
    const elapsed = elapsedShare(cycle, this.today())
    const approver = this.isApprover(viewer, goal, ctx.lines)
    const owner = goal.ownerId === viewer.personId
    const team = goal.teamId ? ctx.teams.get(goal.teamId) : undefined
    const live = goal.status === 'active'
    return {
      id: goal.id,
      kind: goal.teamId ? ('team' as const) : ('person' as const),
      team: team ? { id: team.id, name: team.name } : null,
      person: brief(goal.personId ? ctx.byId.get(goal.personId) : undefined),
      owner: brief(ctx.byId.get(goal.ownerId)),
      status: goal.status,
      title: goal.title,
      measure: goal.measure,
      why: goal.why,
      evidence: approver || managesGoals(viewer) ? goal.evidence : [],
      aiWritten: goal.status === 'to_approve' ? aiWrittenFields(goal.written, goal) : [],
      progress: goal.progress,
      confidence: goal.confidence,
      note: goal.note,
      projected: live ? projectedProgress(goal.progress, elapsed) : null,
      risk: live ? alertReason(goal, elapsed) : null,
      nextUpdateOn: goal.nextUpdateOn,
      lastUpdateAt: goal.lastUpdateAt,
      linkedPlan: goal.developmentPlanId !== null,
      developmentPlanId:
        goal.developmentPlanId && (owner || approver || managesGoals(viewer)) ? goal.developmentPlanId : null,
      canEdit: (goal.status === 'to_approve' || live) && (approver || managesGoals(viewer)),
      canApprove: goal.status === 'to_approve' && approver,
      canUpdate: live && (owner || approver),
      canFinish: (goal.status === 'to_approve' || live) && (approver || managesGoals(viewer)),
    }
  }

  private alertView(alert: AlertRow, goal: GoalRow | undefined, cycle: CycleRow, ctx: Context) {
    const leader = ctx.byId.get(alert.leaderId)
    const owner = goal ? ctx.byId.get(goal.ownerId) : undefined
    const team = goal?.teamId ? ctx.teams.get(goal.teamId) : undefined
    return {
      id: alert.id,
      goalId: alert.goalId,
      reason: alert.reason,
      status: alert.status,
      sent: alert.sent,
      message: alert.message,
      createdAt: alert.createdAt,
      decidedAt: alert.decidedAt,
      leader: brief(leader),
      owner: brief(owner),
      title: goal?.title ?? '',
      team: team ? { id: team.id, name: team.name } : null,
      why:
        goal && owner
          ? alertWhy({
              reason: alert.reason,
              ownerName: firstName(owner),
              ownerIsLeader: goal.teamId !== null,
              title: goal.title,
              progress: goal.progress,
              elapsed: elapsedShare(cycle, this.today()),
            })
          : '',
    }
  }

  async overview(viewer: Viewer) {
    const ctx = await this.context()
    const cycle = await this.deps.store.openCycleRow()
    const manages = managesGoals(viewer)
    if (!cycle)
      return {
        cycle: null,
        proposal: manages ? await this.proposal() : null,
        canManage: manages,
        goals: [],
        alerts: [],
        reports: [],
      }
    const goals = (await this.deps.store.goalsOfCycle(cycle.id)).filter(
      (goal) => goal.status !== 'dropped' && this.canRead(viewer, goal, ctx.lines),
    )
    const byId = new Map(goals.map((goal) => [goal.id, goal]))
    const alerts = manages
      ? await Promise.all(
          (await this.deps.store.alertsOfCycle(cycle.id)).map(async (alert) =>
            this.alertView(
              alert,
              byId.get(alert.goalId) ?? (await this.deps.store.goal(alert.goalId)),
              cycle,
              ctx,
            ),
          ),
        )
      : []
    return {
      cycle: this.cycleView(cycle),
      proposal: null,
      canManage: manages,
      goals: goals.map((goal) => this.goalView(viewer, goal, cycle, ctx)),
      alerts,
      reports: directReports(viewer.personId, ctx.lines)
        .map((id) => ctx.byId.get(id))
        .filter((person): person is Person => person !== undefined && workingStatuses.has(person.status))
        .map((person) => brief(person)),
    }
  }

  private cycleView(cycle: CycleRow) {
    return {
      id: cycle.id,
      name: cycle.name,
      startsOn: cycle.startsOn,
      endsOn: cycle.endsOn,
      updateEveryDays: cycle.updateEveryDays,
      elapsed: elapsedShare(cycle, this.today()),
    }
  }

  private async proposal() {
    const today = this.today()
    const [teams, last] = await Promise.all([this.deps.core.listTeams(), this.deps.store.lastClosedCycle()])
    const proposal = proposeCycle(today)
    const ledTeams = teams.filter((team) => team.leadId !== null)
    return {
      ...proposal,
      updateEveryDays: UPDATE_EVERY_DAYS,
      teams: ledTeams.length,
      previousCycle: last ? { id: last.id, name: last.name } : null,
    }
  }

  async goal(viewer: Viewer, id: string) {
    const { goal, cycle, ctx } = await this.requireGoal(viewer, id)
    const updates = await this.deps.store.updates(goal.id)
    return {
      ...this.goalView(viewer, goal, cycle, ctx),
      cycle: this.cycleView(cycle),
      updates: updates.map((update) => ({
        id: update.id,
        author: brief(update.authorId ? ctx.byId.get(update.authorId) : undefined),
        progress: update.progress,
        confidence: update.confidence,
        comment: update.comment,
        createdAt: update.createdAt,
      })),
    }
  }

  private async requireGoal(viewer: Viewer, id: string) {
    const goal = await this.deps.store.goal(id)
    if (!goal) throw new GoalsError('not_found', 'goal not found')
    const [cycle, ctx] = await Promise.all([this.deps.store.cycle(goal.cycleId), this.context()])
    if (!cycle) throw new GoalsError('not_found', 'goal not found')
    if (!this.canRead(viewer, goal, ctx.lines))
      throw new GoalsError('forbidden', 'the viewer does not read this goal')
    return { goal, cycle, ctx }
  }

  async openCycle(viewer: Viewer, raw: unknown) {
    if (!managesGoals(viewer)) throw new GoalsError('forbidden', 'only the people team opens a goal cycle')
    const input = openCycleInputSchema.parse(raw)
    const cycle = await this.deps.store.openCycle({ id: randomUUID(), ...input, openedBy: viewer.personId })
    if (!cycle) throw new GoalsError('invalid_state', 'a goal cycle is already open')
    const teams = await this.deps.core.listTeams()
    const people = new Map((await this.deps.core.listPeople()).map((person) => [person.id, person]))
    for (const team of teams) {
      const lead = team.leadId ? people.get(team.leadId) : undefined
      if (!lead || !workingStatuses.has(lead.status)) continue
      await this.deps.store.createGoal({
        id: randomUUID(),
        cycleId: cycle.id,
        teamId: team.id,
        personId: null,
        ownerId: lead.id,
        approverId: lead.id,
        status: 'drafting',
        text: { title: '', measure: '', why: '' },
        developmentPlanId: null,
        nextUpdateOn: null,
        approvedBy: null,
        createdBy: viewer.personId,
      })
    }
    await this.deps.actions.record({
      agent: AGENT,
      action: 'open_cycle',
      subjectRef: `goal_cycle:${cycle.id}`,
      input: { by: viewer.personId },
      output: { teams: teams.length },
      error: null,
    })
    return this.overview(viewer)
  }

  async closeCycle(viewer: Viewer, id: string) {
    if (!managesGoals(viewer)) throw new GoalsError('forbidden', 'only the people team closes a goal cycle')
    if (!(await this.deps.store.closeCycle(id, viewer.personId)))
      throw new GoalsError('invalid_state', 'the cycle is not open')
    return this.overview(viewer)
  }

  async create(viewer: Viewer, raw: unknown) {
    const input = newGoalInputSchema.parse(raw)
    const cycle = await this.deps.store.openCycleRow()
    if (!cycle) throw new GoalsError('invalid_state', 'no goal cycle is open')
    const ctx = await this.context()
    const text: GoalText = { title: input.title, measure: input.measure, why: input.why }
    const today = this.today()
    const nextUpdateOn = addDays(today, cycle.updateEveryDays)
    if ('personId' in input) {
      const person = ctx.byId.get(input.personId)
      if (!person || !workingStatuses.has(person.status))
        throw new GoalsError('not_found', 'person not found')
      if (
        input.personId === viewer.personId ||
        !(managesGoals(viewer) || isLeaderOf(viewer.personId, input.personId, ctx.lines))
      )
        throw new GoalsError(
          'forbidden',
          'only the leaders of the person or the people team set person goals',
        )
      const goal = await this.deps.store.createGoal({
        id: randomUUID(),
        cycleId: cycle.id,
        teamId: null,
        personId: person.id,
        ownerId: person.id,
        approverId: person.leaderId,
        status: 'active',
        text,
        developmentPlanId: input.linkPlan ? await this.deps.store.activePlanOf(person.id) : null,
        nextUpdateOn,
        approvedBy: viewer.personId,
        createdBy: viewer.personId,
      })
      await this.tell(
        person.id,
        (target) =>
          `Oi, ${firstName(target)}! Sua liderança combinou uma meta com você para ${cycle.name}: "${goal.title}". A cada ${cycle.updateEveryDays} dias eu passo aqui para saber como está: <${this.url(goal)}|ver a meta>.`,
      )
      return this.goal(viewer, goal.id)
    }
    const team = ctx.teams.get(input.teamId)
    if (!team?.leadId) throw new GoalsError('not_found', 'team not found')
    if (
      !(
        managesGoals(viewer) ||
        team.leadId === viewer.personId ||
        isLeaderOf(viewer.personId, team.leadId, ctx.lines)
      )
    )
      throw new GoalsError('forbidden', 'only the team leaders or the people team set team goals')
    const goal = await this.deps.store.createGoal({
      id: randomUUID(),
      cycleId: cycle.id,
      teamId: team.id,
      personId: null,
      ownerId: team.leadId,
      approverId: team.leadId,
      status: 'active',
      text,
      developmentPlanId: null,
      nextUpdateOn,
      approvedBy: viewer.personId,
      createdBy: viewer.personId,
    })
    return this.goal(viewer, goal.id)
  }

  async edit(viewer: Viewer, id: string, raw: unknown) {
    const text = goalTextSchema.parse(raw)
    const { goal, ctx } = await this.requireGoal(viewer, id)
    if (!(this.isApprover(viewer, goal, ctx.lines) || managesGoals(viewer)))
      throw new GoalsError('forbidden', 'only the leaders change the goal')
    if (!(await this.deps.store.saveText(goal.id, text)))
      throw new GoalsError('invalid_state', 'the goal is not open for changes')
    return this.goal(viewer, id)
  }

  async approve(viewer: Viewer, id: string) {
    const { goal, cycle, ctx } = await this.requireGoal(viewer, id)
    if (!this.isApprover(viewer, goal, ctx.lines))
      throw new GoalsError('forbidden', 'only the leader approves the goal')
    if (goal.status !== 'to_approve' || !goal.title.trim())
      throw new GoalsError('invalid_state', 'the goal is not waiting for the leader')
    if (
      !(await this.deps.store.approve(goal.id, viewer.personId, addDays(this.today(), cycle.updateEveryDays)))
    )
      throw new GoalsError('invalid_state', 'the goal is not waiting for the leader')
    return this.goal(viewer, id)
  }

  async finish(viewer: Viewer, id: string, raw: unknown) {
    const { status } = finishInputSchema.parse(raw)
    const { goal, ctx } = await this.requireGoal(viewer, id)
    if (!(this.isApprover(viewer, goal, ctx.lines) || managesGoals(viewer)))
      throw new GoalsError('forbidden', 'only the leaders close the goal')
    if (!(await this.deps.store.finish(goal.id, status)))
      throw new GoalsError('invalid_state', 'the goal is not open')
    return this.goal(viewer, id)
  }

  async update(viewer: Viewer, id: string, raw: unknown) {
    const input = updateInputSchema.parse(raw)
    const { goal, cycle, ctx } = await this.requireGoal(viewer, id)
    if (goal.ownerId !== viewer.personId && !this.isApprover(viewer, goal, ctx.lines))
      throw new GoalsError('forbidden', 'only the owner and the leaders update the goal')
    const today = this.today()
    const elapsed = elapsedShare(cycle, today)
    const previous = goal.lastUpdateAt ? goal.progress : null
    const updated = await this.deps.store.recordUpdate({
      id: randomUUID(),
      goalId: goal.id,
      authorId: viewer.personId,
      update: input,
      note: progressNote(previous, input.progress, elapsed),
      nextUpdateOn: addDays(today, cycle.updateEveryDays),
    })
    if (!updated) throw new GoalsError('invalid_state', 'the goal is not active')
    await this.flag(updated, cycle, ctx)
    return this.goal(viewer, id)
  }

  private async flag(goal: GoalRow, cycle: CycleRow, ctx: Context): Promise<void> {
    const elapsed = elapsedShare(cycle, this.today())
    const reason = alertReason(goal, elapsed)
    if (!reason) return
    const leaderId = this.alertLeaderOf(goal, ctx)
    const leader = leaderId ? ctx.byId.get(leaderId) : undefined
    const owner = ctx.byId.get(goal.ownerId)
    if (!leader || !owner || !workingStatuses.has(leader.status)) return
    const alert = await this.deps.store.proposeAlert({
      id: randomUUID(),
      goalId: goal.id,
      leaderId: leader.id,
      reason,
      message: alertMessage({
        reason,
        leaderName: firstName(leader),
        ownerName: firstName(owner),
        ownerIsLeader: goal.teamId !== null,
        title: goal.title,
        progress: goal.progress,
        elapsed,
        url: this.url(goal),
      }),
      quietDays: ALERT_QUIET_DAYS,
    })
    if (alert)
      await this.deps.actions.record({
        agent: AGENT,
        action: 'propose_alert',
        subjectRef: `goal:${goal.id}`,
        input: { reason },
        output: { alert: alert.id },
        error: null,
      })
  }

  private async requireAlert(viewer: Viewer, id: string) {
    if (!managesGoals(viewer)) throw new GoalsError('forbidden', 'only the people team decides goal alerts')
    const alert = await this.deps.store.alert(id)
    if (!alert) throw new GoalsError('not_found', 'alert not found')
    return alert
  }

  async decide(viewer: Viewer, id: string, raw: unknown) {
    const input = decideInputSchema.parse(raw)
    const alert = await this.requireAlert(viewer, id)
    if (alert.status !== 'proposed') throw new GoalsError('invalid_state', 'the alert was already decided')
    const message = input.decision === 'approve' ? (input.message ?? alert.message) : alert.message
    const decided = await this.deps.store.decideAlert(
      alert.id,
      input.decision === 'approve' ? 'approved' : 'dismissed',
      viewer.personId,
      message,
    )
    if (!decided) throw new GoalsError('invalid_state', 'the alert was already decided')
    if (input.decision === 'approve') {
      const sent = await this.send(decided.leaderId, message)
      if (sent) await this.deps.store.markSent(decided.id)
      await this.deps.actions.record({
        agent: AGENT,
        action: 'alert_leader',
        subjectRef: `goal:${decided.goalId}`,
        input: { alert: decided.id, approvedBy: viewer.personId },
        output: { sent },
        error: null,
      })
    }
    return this.overview(viewer)
  }

  async undo(viewer: Viewer, id: string) {
    const alert = await this.requireAlert(viewer, id)
    if (alert.status !== 'dismissed' || !(await this.deps.store.undoDismiss(alert.id)))
      throw new GoalsError('invalid_state', 'only a dismissed alert comes back')
    return this.overview(viewer)
  }

  async goalEvidenceOf(personId: string, from: string, to: string): Promise<GoalEvidence[]> {
    return (await this.deps.store.ofPerson(personId, from, to)).map((goal) => ({
      goalId: goal.id,
      kind: goal.teamId ? 'team' : 'person',
      cycleName: goal.cycle.name,
      endsOn: goal.cycle.endsOn,
      title: goal.title,
      measure: goal.measure,
      progress: goal.progress,
      confidence: goal.confidence,
      status: goal.status,
      note: goal.note,
    }))
  }

  async tick(): Promise<void> {
    if (this.ticking) return
    this.ticking = true
    try {
      for (const goal of await this.deps.store.drafting(10)) {
        await this.draft(goal).catch((error: unknown) =>
          console.error(`team goals draft ${goal.id} failed`, shortError(error)),
        )
      }
      for (const pending of await this.deps.store.toNotify()) {
        if (await this.deps.store.markTeamNotified(pending.cycleId, pending.teamId))
          await this.tellLeaderDraft(pending.approverId, pending.teamId)
      }
      const today = this.today()
      const due = await this.deps.store.dueForUpdate(today)
      if (due.length === 0) return
      const ctx = await this.context()
      const cycles = new Map<string, CycleRow | undefined>()
      for (const goal of due) {
        if (!cycles.has(goal.cycleId)) cycles.set(goal.cycleId, await this.deps.store.cycle(goal.cycleId))
        const cycle = cycles.get(goal.cycleId)
        if (!cycle) continue
        const asked = await this.deps.store.asked(
          goal.id,
          addDays(today, cycle.updateEveryDays),
          goal.nextUpdateOn,
        )
        if (!asked) continue
        await this.askUpdate(asked, cycle)
        await this.flag(asked, cycle, ctx)
      }
    } finally {
      this.ticking = false
    }
  }

  startTicker(intervalMs = 5 * 60 * 1000): void {
    if (this.ticker) return
    this.ticker = setInterval(() => {
      this.tick().catch((error: unknown) => console.error('goals tick failed', shortError(error)))
    }, intervalMs)
    this.ticker.unref()
  }

  stopTicker(): void {
    if (this.ticker) clearInterval(this.ticker)
    this.ticker = null
  }

  private async agreementsOf(leaderId: string, today: string): Promise<LeaderAgreement[]> {
    const reader: Reader = { agent: AGENT, purpose: 'team_goals_draft' }
    const evidence = await this.deps.evidence.reviewEvidenceOf(
      reader,
      leaderId,
      addDays(today, -AGREEMENT_DAYS),
      today,
    )
    return evidence.meetings
      .filter((meeting) => meeting.agreements.length > 0)
      .slice(-12)
      .map((meeting) => ({ heldAt: meeting.heldAt, kind: meeting.kind, agreements: meeting.agreements }))
  }

  private async draft(seed: GoalRow): Promise<void> {
    const attempts = await this.deps.store.countDraftAttempt(seed.id)
    const cycle = await this.deps.store.cycle(seed.cycleId)
    const team = seed.teamId
      ? (await this.deps.core.listTeams()).find((item) => item.id === seed.teamId)
      : undefined
    if (!cycle || !team) return
    const today = this.today()
    let drafted: Awaited<ReturnType<typeof draftTeamGoals>> | null = null
    try {
      const last = await this.deps.store.lastClosedCycle()
      const previous = last
        ? (await this.deps.store.goalsOfCycle(last.id)).filter(
            (goal) => goal.teamId === team.id && goal.status !== 'drafting',
          )
        : []
      drafted = await draftTeamGoals(this.deps.gateway, this.deps.actions, {
        subjectRef: `goal:${seed.id}`,
        today,
        teamName: team.name,
        cycle: { name: cycle.name, startsOn: cycle.startsOn, endsOn: cycle.endsOn },
        previous: last
          ? {
              cycleName: last.name,
              goals: previous.map((goal) => ({
                title: goal.title,
                measure: goal.measure,
                progress: goal.progress,
                status: goal.status,
                note: goal.note,
              })),
            }
          : null,
        agreements: await this.agreementsOf(seed.ownerId, today),
      })
    } catch (error) {
      const off = error instanceof ModelGatewayError && error.code === 'not_configured'
      if (!off && attempts < MAX_DRAFT_ATTEMPTS) {
        console.error(`team goals draft ${seed.id} failed`, shortError(error))
        return
      }
    }
    const [first, ...rest] = drafted ?? []
    if (!first) {
      await this.deps.store.saveDraft(
        seed.id,
        {
          title: '',
          measure: '',
          why: 'A IA não conseguiu propor as metas deste time. A liderança escreve as metas e aprova.',
        },
        [],
        null,
      )
      return
    }
    for (const extra of rest)
      await this.deps.store.createDrafted(
        {
          id: randomUUID(),
          cycleId: seed.cycleId,
          teamId: seed.teamId,
          personId: null,
          ownerId: seed.ownerId,
          approverId: seed.approverId,
          status: 'to_approve',
          text: extra.text,
          developmentPlanId: null,
          nextUpdateOn: null,
          approvedBy: null,
          createdBy: null,
        },
        extra.evidence,
        extra.text,
      )
    await this.deps.store.saveDraft(seed.id, first.text, first.evidence, first.text)
  }

  private url(goal: Pick<GoalRow, 'id'>) {
    return `${this.deps.baseUrl.replace(/\/$/, '')}/goals/${goal.id}`
  }

  private async send(personId: string, text: string): Promise<boolean> {
    const { slack, core } = this.deps
    if (!slack) return false
    try {
      const person = await core.getPerson(personId)
      if (!person || person.status === 'offboarded') return false
      const userId = await slack.direct.userByEmail(person.workEmail.toLowerCase())
      if (!userId) return false
      await slack.direct.direct(userId, { text })
      return true
    } catch (error) {
      console.error(`goals message to ${personId} not sent`, shortError(error))
      return false
    }
  }

  private async tell(personId: string | null, text: (person: Person) => string): Promise<void> {
    if (!personId) return
    const person = await this.deps.core.getPerson(personId)
    if (person) await this.send(personId, text(person))
  }

  private async tellLeaderDraft(leaderId: string, teamId: string): Promise<void> {
    const team = (await this.deps.core.listTeams()).find((item) => item.id === teamId)
    const base = this.deps.baseUrl.replace(/\/$/, '')
    await this.tell(
      leaderId,
      (leader) =>
        `Oi, ${firstName(leader)}! Propus as metas de ${team?.name ?? 'seu time'} para o ciclo a partir do ciclo passado e das suas conversas recentes. Ajuste o que quiser e aprove: <${base}/goals|abrir as metas>.`,
    )
  }

  private async askUpdate(goal: GoalRow, cycle: CycleRow): Promise<void> {
    const deadline = shortDate(cycle.endsOn)
    await this.tell(
      goal.ownerId,
      (owner) =>
        `Oi, ${firstName(owner)}! Como está a meta "${goal.title}"? Ela está em ${goal.progress}% e o ciclo fecha em ${deadline}. Atualize em um minuto: <${this.url(goal)}|atualizar a meta>.`,
    )
  }
}
