import type { AgentActionLog } from '../agents/actions.js'
import type { ModelGateway } from '../agents/gateway.js'
import type { CoreStore } from '../core/store.js'
import type { Viewer } from '../core/types.js'
import { canAct, canFollow, type FlowSubject, isPeopleTeam } from '../flows/policy.js'
import { recruitingTemplate } from '../flows/recruiting.js'
import type { FlowStore } from '../flows/store.js'
import type { Stage, StepOwner } from '../flows/types.js'
import type { Reader } from '../security/audit.js'
import type { OpeningHistory } from './history.js'
import {
  approvalOf,
  defaultMessageApproval,
  type MessageApproval,
  type MessageApprovalStore,
} from './message-approval.js'
import type { Calendar, CandidateMessenger } from './ports.js'
import { defaultWorkingHours, type WorkingHours } from './slots.js'
import type { RecruitingStore } from './store.js'
import type { Application, Candidate, Opening } from './types.js'

export class RecruitingError extends Error {
  constructor(
    readonly code:
      | 'not_found'
      | 'forbidden'
      | 'invalid_state'
      | 'invalid_input'
      | 'unprocessable'
      | 'duplicate'
      | 'no_slot'
      | 'in_use',
    message: string,
  ) {
    super(message)
    this.name = 'RecruitingError'
  }
}

export type RecruitingDeps = {
  core: CoreStore
  store: RecruitingStore
  flows: FlowStore
  gateway: ModelGateway
  actions: AgentActionLog
  messenger: CandidateMessenger
  calendar: Calendar
  now?: () => Date
  workingHours?: WorkingHours
  recording?: { guestEmail: string | null } | null
  policies?: PolicyLookup | null
  openingHistory?: OpeningHistory | null
  messageApproval?: MessageApprovalStore
  baseUrl?: string
}

const openedStatuses: readonly Opening['status'][] = ['open', 'closed']

export type PolicySource = { policyId: string; title: string; section: string }
export type PolicyDraft = { answer: string; gap: string | null; sources: PolicySource[] }
export type PolicyLookup = { draftForCandidate(question: string): Promise<PolicyDraft | null> }

export const AGENT = 'recruiting'
export const FLOW = recruitingTemplate.key

export const agentReader = (purpose: string): Reader => ({ agent: AGENT, purpose })

export const viewerReader = (viewer: Viewer, purpose: string): Reader => ({
  personId: viewer.personId,
  purpose,
})

export const SUMMARY_MAX = 280

const FEEDBACK_ON_ITS_OWN_AFTER = 60 * 60 * 1000

export function shorten(text: string, max: number): string {
  if (text.length <= max) return text
  const cut = text.slice(0, max - 1)
  const space = cut.lastIndexOf(' ')
  return `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s.,;:]+$/, '')}…`
}

export function stageAfterScreening(opening: Pick<Opening, 'stages'>): Stage {
  const assessmentIndex = opening.stages.findIndex((stage) => stage.key === 'assessment')
  return (opening.stages[assessmentIndex + 1] ?? opening.stages[opening.stages.length - 1]) as Stage
}

export const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name

export const logFailure = (what: string, id: string) => (error: unknown) =>
  console.error(`${what} failed for ${id}`, error instanceof Error ? error.message : error)

export type LoadedApplication = { application: Application; opening: Opening; candidate: Candidate }

export class RecruitingContext {
  readonly now: () => Date
  readonly hours: WorkingHours

  constructor(readonly deps: RecruitingDeps) {
    this.now = deps.now ?? (() => new Date())
    this.hours = deps.workingHours ?? defaultWorkingHours
  }

  async standardApproval(): Promise<MessageApproval> {
    return (await this.deps.messageApproval?.get()) ?? defaultMessageApproval
  }

  async approvalOf(opening: Pick<Opening, 'messageApproval'>): Promise<MessageApproval> {
    return approvalOf(opening, await this.standardApproval())
  }

  async pendingFeedback(opening: Opening) {
    const { feedback } = await this.approvalOf(opening)
    return {
      feedbackStatus: 'pending' as const,
      feedbackApprovedBy: null,
      feedbackDueAt: feedback
        ? null
        : new Date(this.now().getTime() + FEEDBACK_ON_ITS_OWN_AFTER).toISOString(),
    }
  }

  async leaderStillLeads(opening: Pick<Opening, 'hiringManagerId' | 'status' | 'teamId'>): Promise<boolean> {
    const { core } = this.deps
    const leaderId = opening.hiringManagerId
    const [reports, teams] = await Promise.all([core.directReports(leaderId), core.listTeams()])
    if (reports.some((person) => person.status !== 'offboarded')) return true
    if (teams.some((team) => team.leadId === leaderId)) return true
    if (opening.status === 'closed') return false
    return !teams.find((team) => team.id === opening.teamId)?.leadId
  }

  async subjectOf(opening: Opening, viewer: Viewer): Promise<FlowSubject & { requestedBy: string | null }> {
    const { hiringManagerId } = opening
    const leftTheLead = viewer.personId === hiringManagerId && !(await this.leaderStillLeads(opening))
    return {
      leaderId: leftTheLead ? null : hiringManagerId,
      isLeaderAbove: await this.deps.core.isLeaderOf(viewer.personId, hiringManagerId),
      requestedBy: openedStatuses.includes(opening.status) ? null : opening.requestedBy,
    }
  }

  async canSee(viewer: Viewer, opening: Opening): Promise<boolean> {
    return canFollow(viewer, await this.subjectOf(opening, viewer))
  }

  async requireOpening(viewer: Viewer, id: string): Promise<Opening> {
    const opening = await this.deps.store.getOpening(id)
    if (!opening || !(await this.canSee(viewer, opening))) {
      throw new RecruitingError('not_found', 'opening not found')
    }
    return opening
  }

  async requireInTeam(viewer: Viewer, opening: Opening): Promise<void> {
    if (!(await this.canSee({ ...viewer, roles: [] }, opening))) {
      throw new RecruitingError('not_found', 'not found in the team')
    }
  }

  async visibleOpenings(viewer: Viewer, status?: Opening['status']): Promise<Opening[]> {
    const openings = await this.deps.store.listOpenings({ status })
    if (isPeopleTeam(viewer)) return openings
    const visible: Opening[] = []
    for (const opening of openings) if (await this.canSee(viewer, opening)) visible.push(opening)
    return visible
  }

  async requireAct(viewer: Viewer, opening: Opening, owner: StepOwner): Promise<void> {
    if (!canAct(viewer, owner, await this.subjectOf(opening, viewer))) {
      throw new RecruitingError('forbidden', 'this step belongs to someone else')
    }
  }

  requirePeopleTeam(viewer: Viewer): void {
    if (!isPeopleTeam(viewer)) throw new RecruitingError('forbidden', 'only the people team decides this')
  }

  stageAfterScreening(opening: Opening): Stage {
    return stageAfterScreening(opening)
  }

  async chainOf(opening: Opening): Promise<string[]> {
    const ids = [opening.id]
    let previous = opening.previousOpeningId
    while (previous && !ids.includes(previous) && ids.length < 10) {
      ids.push(previous)
      previous = (await this.deps.store.getOpening(previous))?.previousOpeningId ?? null
    }
    return ids
  }

  async lessons(opening: Opening, step: string): Promise<string[]> {
    const chain = await this.chainOf(opening)
    const lessons = await this.deps.flows.listLessons({
      flow: FLOW,
      step,
      scopeRefs: [...chain.map((id) => `opening:${id}`), `flow:${FLOW}`],
    })
    return lessons.map((lesson) => lesson.lesson)
  }

  event(applicationId: string, actorId: string | null, type: string, summary: string, data = {}) {
    return this.deps.store.addEvent({
      applicationId,
      actorId,
      type,
      summary: shorten(summary, SUMMARY_MAX),
      data,
    })
  }

  async loadApplication(id: string): Promise<LoadedApplication | undefined> {
    const application = await this.deps.store.getApplication(id)
    if (!application) return undefined
    const opening = await this.deps.store.getOpening(application.openingId)
    const candidate = await this.deps.store.getApplicant(application.id)
    if (!opening || !candidate) return undefined
    return { application, opening, candidate }
  }

  async requireApplication(viewer: Viewer, id: string): Promise<LoadedApplication> {
    const loaded = await this.loadApplication(id)
    if (!loaded || !(await this.canSee(viewer, loaded.opening))) {
      throw new RecruitingError('not_found', 'application not found')
    }
    return loaded
  }

  stageOf(opening: Opening, key: string): Stage {
    const stage = opening.stages.find((s) => s.key === key)
    if (!stage) throw new RecruitingError('invalid_input', `unknown stage ${key}`)
    return stage
  }

  ownerToAct(stage: Stage): StepOwner {
    return stage.owner === 'agent' ? 'people_team' : stage.owner
  }

  async nameOf(personId: string): Promise<string> {
    const person = await this.deps.core.getPerson(personId)
    return person?.preferredName ?? person?.name ?? 'Alguém'
  }
}
