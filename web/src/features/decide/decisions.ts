import type { Session } from '../../session/session.js'
import { canFollowAdmissions } from '../admission/access.js'
import { type AdmissionRequest, loadOpenRequests, type OpenRequest, type StepView } from '../admission/api.js'
import { emailState, isEmail } from '../admission/emails.js'
import { loadSurveys, managesClimate, type SurveySummary } from '../climate/climate-api.js'
import { type GroupReading, loadSignals } from '../climate/signals-api.js'
import { type Finding, loadInsights, readsIndicators } from '../indicators/api.js'
import { pendingFindings } from '../indicators/view.js'
import { type LeaderSummary, loadLeaders } from '../leadership/api.js'
import { followsLeaders } from '../leadership/feature.js'
import { loadReports, type ReportSummary } from '../listening/api.js'
import { receivesReports } from '../listening/feature.js'
import { needsAnswer } from '../listening/view.js'
import {
  type Board,
  loadPolicyBoard,
  managesPolicies,
  type Notice,
  type Suggestion,
} from '../policies/api.js'
import type { RecruitingClient } from '../recruiting/api/client.js'
import type { OpeningRow, VerdictRow } from '../recruiting/api/schemas.js'
import { canFollowReviews } from '../reviews/feature.js'
import {
  type Cycle,
  followsAllCycles,
  loadCalibration,
  loadCycles,
  loadProposal,
  type Proposal,
} from '../reviews/performance-api.js'
import { loadProbationList, type ProbationSummary } from '../reviews/probation-api.js'
import { loadWaitingStandouts, readsStandout, type WaitingStandout } from '../standout/api.js'
import { loadBoard, loadPayroll, type PendingCard } from '../time/api.js'
import { loadPending, type PendingAdjustment } from '../time/clock-api.js'
import { canSeeCompanyBoard } from '../time/people-time-off-page.js'
import { loadWork, type Work } from './work-api.js'

export const decisionAreas = [
  'openings',
  'enter_and_leave',
  'promotions',
  'probation',
  'performance',
  'leadership',
  'climate',
  'time_off',
  'time_clock',
  'listening',
  'indicators',
  'policies',
  'standout',
] as const
export type DecisionArea = (typeof decisionAreas)[number]

export type DecisionFact = { text: string; tone?: 'ai' | 'risk' }

export type Decision =
  | { area: 'openings'; id: string; opening: OpeningRow; summary: string; applicationId?: string }
  | { area: 'openings'; id: string; opening: OpeningRow; verdict: VerdictRow }
  | { area: 'enter_and_leave'; id: string; request: AdmissionRequest; step: StepView | null }
  | { area: 'promotions'; id: string; request: AdmissionRequest; step: StepView | null }
  | { area: 'probation'; id: string; period: ProbationSummary }
  | { area: 'performance'; id: string; proposal: Proposal }
  | { area: 'performance'; id: string; cycle: Cycle; suggestions: number }
  | { area: 'leadership'; id: string; leader: LeaderSummary; people: number; days: number }
  | { area: 'climate'; id: string; survey: SurveySummary }
  | { area: 'climate'; id: string; reading: GroupReading }
  | { area: 'time_off'; id: string; card: PendingCard }
  | { area: 'time_off'; id: string; toPayroll: number }
  | { area: 'time_clock'; id: string; adjustment: PendingAdjustment }
  | { area: 'listening'; id: string; report: ReportSummary }
  | { area: 'indicators'; id: string; finding: Finding }
  | { area: 'policies'; id: string; notice: Notice }
  | { area: 'policies'; id: string; suggestion: Suggestion }
  | { area: 'standout'; id: string; person: WaitingStandout }

export const caringAreas = ['openings', 'enter_and_leave', 'probation', 'climate'] as const
export type CaringArea = (typeof caringAreas)[number]
export type Caring = Partial<Record<CaringArea, number>>

export type LiveStep = { key: string; name: string; state: 'done' | 'current' | 'next' }
export type LiveRun = { id: string; title: string; to: string; steps: LiveStep[] }

export type DecisionsResult = {
  decisions: Decision[]
  failed: DecisionArea[]
  caring: Caring
  work: Work | null
  live?: LiveRun[]
}

const openRequestStatuses: readonly AdmissionRequest['status'][] = [
  'planning',
  'awaiting_plan_approval',
  'running',
]

export function openingDecisions(rows: readonly OpeningRow[]): Decision[] {
  const seen = new Set<string>()
  return rows.flatMap((opening): Decision[] => {
    if (seen.has(opening.id)) return []
    seen.add(opening.id)
    const verdicts: Decision[] = opening.verdicts.map((verdict) => ({
      area: 'openings',
      id: `verdict:${verdict.id}`,
      opening,
      verdict,
    }))
    if (opening.now?.kind !== 'waiting_on_you') return verdicts
    const { summary, applicationId } = opening.now
    return [...verdicts, { area: 'openings', id: `opening:${opening.id}`, opening, summary, applicationId }]
  })
}

export function pendingStep(steps: readonly StepView[]): StepView | null {
  return (
    steps.find(
      (step) =>
        (step.status === 'awaiting_approval' && step.canDecide) || (step.status === 'waiting' && step.canAct),
    ) ?? null
  )
}

export function admissionDecision(
  request: AdmissionRequest,
  steps: readonly StepView[] | null,
  canDecidePlan = true,
): Decision | null {
  if (request.status === 'awaiting_plan_approval') {
    return canDecidePlan
      ? { area: 'enter_and_leave', id: `admission:${request.id}`, request, step: null }
      : null
  }
  const leaving = request.kind === 'offboarding'
  const step = steps ? pendingStep(leaving ? steps.filter((item) => !isEmail(item)) : steps) : null
  return step ? { area: 'enter_and_leave', id: `admission:${request.id}`, request, step } : null
}

export function promotionDecision(
  request: AdmissionRequest,
  steps: readonly StepView[],
  viewer: { canDecidePlan: boolean; payroll: boolean },
): Decision | null {
  if (request.kind !== 'position_change') return null
  const id = `promotion:${request.id}`
  if (request.status === 'awaiting_plan_approval')
    return viewer.canDecidePlan ? { area: 'promotions', id, request, step: null } : null
  const mine = steps.filter(
    (step) =>
      step.owner !== 'leader' &&
      step.approval !== 'leader' &&
      (step.approval !== 'payroll' || viewer.payroll),
  )
  const step = pendingStep(mine)
  return step ? { area: 'promotions', id, request, step } : null
}

const readableEmail = (step: StepView, peopleTeam: boolean) =>
  isEmail(step) &&
  ((step.status === 'awaiting_approval' && step.canDecide) || (peopleTeam && emailState(step) === 'failed'))

export function exitEmailDecisions(
  request: AdmissionRequest,
  steps: readonly StepView[],
  peopleTeam: boolean,
): Decision[] {
  if (request.kind !== 'offboarding' || request.status !== 'running') return []
  return steps
    .filter((step) => readableEmail(step, peopleTeam))
    .map((step) => ({ area: 'enter_and_leave', id: `email:${request.id}:${step.key}`, request, step }))
}

export function probationDecisions(periods: readonly ProbationSummary[]): Decision[] {
  return periods
    .filter((period) => period.waitingDecision)
    .map((period) => ({ area: 'probation', id: `probation:${period.id}`, period }))
}

export function leadershipDecisions(leaders: readonly LeaderSummary[]): Decision[] {
  return leaders.flatMap((leader) =>
    leader.alerts.flatMap((alert) =>
      alert.kind === 'no_conversation' && alert.people > 0
        ? [
            {
              area: 'leadership' as const,
              id: `leader:${leader.leader.id}`,
              leader,
              people: alert.people,
              days: alert.days,
            },
          ]
        : [],
    ),
  )
}

export function climateDecisions(surveys: readonly SurveySummary[]): Decision[] {
  return surveys
    .filter((survey) => survey.status === 'draft')
    .map((survey) => ({ area: 'climate', id: `survey:${survey.id}`, survey }))
}

export function timeOffDecisions(cards: readonly PendingCard[], toPayroll = 0): Decision[] {
  const decisions: Decision[] = cards
    .filter((card) => card.canDecide)
    .map((card) => ({ area: 'time_off', id: `time-off:${card.id}`, card }))
  return toPayroll > 0 ? [{ area: 'time_off', id: 'time-off:payroll', toPayroll }, ...decisions] : decisions
}

export function timeClockDecisions(items: readonly PendingAdjustment[]): Decision[] {
  return items.map((adjustment) => ({ area: 'time_clock', id: `time-clock:${adjustment.id}`, adjustment }))
}

export function listeningDecisions(reports: readonly ReportSummary[]): Decision[] {
  return reports
    .filter(needsAnswer)
    .map((report) => ({ area: 'listening', id: `report:${report.id}`, report }))
}

export function performanceDecisions(
  proposal: Proposal | null,
  calibration: readonly { cycle: Cycle; suggestions: number }[],
): Decision[] {
  const open: Decision[] = calibration
    .filter((item) => item.suggestions > 0)
    .map((item) => ({ area: 'performance', id: `calibration:${item.cycle.id}`, ...item }))
  return proposal ? [{ area: 'performance', id: 'performance:proposal', proposal }, ...open] : open
}

export function climateReadingDecisions(groups: readonly GroupReading[]): Decision[] {
  return groups
    .filter((reading) => reading.status === 'proposed')
    .map((reading) => ({ area: 'climate', id: `climate-reading:${reading.id}`, reading }))
}

export function indicatorDecisions(findings: readonly Finding[]): Decision[] {
  return findings.map((finding) => ({ area: 'indicators', id: `insight:${finding.id}`, finding }))
}

export function policyDecisions(board: Board): Decision[] {
  const notices: Decision[] = board.notices
    .filter((notice) => notice.status === 'proposed')
    .map((notice) => ({ area: 'policies', id: `policy-notice:${notice.id}`, notice }))
  const suggestions: Decision[] = board.suggestions.map((suggestion) => ({
    area: 'policies',
    id: `policy-topic:${suggestion.topic}`,
    suggestion,
  }))
  return [...notices, ...suggestions]
}

export function standoutDecisions(people: readonly WaitingStandout[]): Decision[] {
  return people.map((person) => ({ area: 'standout', id: `standout:${person.personId}`, person }))
}

export function countByArea(decisions: readonly Decision[]): Record<DecisionArea, number> {
  const counts = Object.fromEntries(decisionAreas.map((area) => [area, 0])) as Record<DecisionArea, number>
  for (const decision of decisions) counts[decision.area] += 1
  return counts
}

type Loaded = { decisions: Decision[]; caring?: number; live?: LiveRun[] }

const requestPages: Record<string, string> = {
  offboarding: '/offboardings',
  position_change: '/promotions',
}

const doneSteps: readonly StepView['status'][] = ['done', 'skipped']

export function liveRun(request: OpenRequest): LiveRun | null {
  if (request.status !== 'running') return null
  const steps = [...request.steps].sort((left, right) => left.position - right.position)
  const current = steps.findIndex((step) => step.status === 'running' && step.owner === 'agent')
  if (current < 0) return null
  return {
    id: request.id,
    title: request.title,
    to: `${requestPages[request.kind] ?? '/admissions'}/${request.id}`,
    steps: steps.map((step, index) => ({
      key: step.key,
      name: step.definition.name,
      state: index === current ? 'current' : doneSteps.includes(step.status) ? 'done' : 'next',
    })),
  }
}

type Source = {
  area: DecisionArea
  visible: (session: Session) => boolean
  load: (signal: AbortSignal) => Promise<Loaded>
}

async function requestDecisions(
  signal: AbortSignal,
  viewer: { peopleTeam: boolean; payroll: boolean },
): Promise<Loaded> {
  const { requests } = await loadOpenRequests(signal)
  const open = requests.filter((request) => openRequestStatuses.includes(request.status))
  const caring = open.filter(
    (request) => request.kind !== 'position_change' && request.status !== 'awaiting_plan_approval',
  ).length
  const decisions = open.flatMap((request) =>
    request.kind === 'position_change'
      ? [
          promotionDecision(request, request.steps, {
            canDecidePlan: request.canDecidePlan,
            payroll: viewer.payroll,
          }),
        ]
      : [
          admissionDecision(request, request.steps, request.canDecidePlan),
          ...exitEmailDecisions(request, request.steps, viewer.peopleTeam),
        ],
  )
  const live = open.flatMap((request) => {
    const run = liveRun(request)
    return run ? [run] : []
  })
  return { decisions: decisions.filter((decision): decision is Decision => decision !== null), caring, live }
}

export function decisionSources(session: Session, recruiting: RecruitingClient): Source[] {
  return [
    {
      area: 'openings',
      visible: () => true,
      load: async () => {
        const [open, draft] = await Promise.all([
          recruiting.listOpenings('open'),
          recruiting.listOpenings('draft'),
        ])
        return {
          decisions: openingDecisions([...draft.openings, ...open.openings]),
          caring: open.counts.open,
        }
      },
    },
    {
      area: 'enter_and_leave',
      visible: canFollowAdmissions,
      load: (signal) =>
        requestDecisions(signal, {
          peopleTeam: session.roles.includes('people_team'),
          payroll: session.roles.includes('payroll'),
        }),
    },
    {
      area: 'probation',
      visible: canFollowReviews,
      load: async (signal) => {
        const periods = await loadProbationList('open', session)(signal)
        return {
          decisions: probationDecisions(periods),
          caring: periods.filter((period) => period.status === 'open').length,
        }
      },
    },
    {
      area: 'performance',
      visible: followsAllCycles,
      load: async (signal) => {
        const [{ proposal }, cycles] = await Promise.all([loadProposal(signal), loadCycles(signal)])
        const calibration = await Promise.all(
          cycles
            .filter((cycle) => cycle.status === 'open')
            .map(async (cycle) => ({
              cycle,
              suggestions: (await loadCalibration(cycle.id)(signal)).length,
            })),
        )
        return { decisions: performanceDecisions(proposal, calibration) }
      },
    },
    {
      area: 'leadership',
      visible: followsLeaders,
      load: async (signal) => {
        const leaders = await loadLeaders('month', signal)
        return { decisions: leadershipDecisions(leaders.leaders) }
      },
    },
    {
      area: 'climate',
      visible: managesClimate,
      load: async (signal) => {
        const [surveys, readings] = await Promise.all([
          loadSurveys(session)(signal),
          loadSignals(signal)
            .then((signals) => signals.reading?.groups ?? [])
            .catch(() => []),
        ])
        return {
          decisions: [...climateReadingDecisions(readings), ...climateDecisions(surveys)],
          caring: surveys.filter((survey) => survey.status === 'open').length,
        }
      },
    },
    {
      area: 'time_off',
      visible: canSeeCompanyBoard,
      load: async (signal) => {
        const [board, payroll] = await Promise.all([
          loadBoard({ scope: 'company' })(signal),
          session.roles.includes('payroll') ? loadPayroll(signal) : null,
        ])
        return { decisions: timeOffDecisions(board.pending, payroll?.items.length ?? 0) }
      },
    },
    {
      area: 'time_clock',
      visible: (viewer) => viewer.roles.includes('people_team'),
      load: async (signal) => ({ decisions: timeClockDecisions((await loadPending(signal)).items) }),
    },
    {
      area: 'listening',
      visible: receivesReports,
      load: async (signal) => {
        return { decisions: listeningDecisions(await loadReports(signal)) }
      },
    },
    {
      area: 'indicators',
      visible: readsIndicators,
      load: async (signal) => ({
        decisions: indicatorDecisions(pendingFindings((await loadInsights(signal)).note)),
      }),
    },
    {
      area: 'policies',
      visible: managesPolicies,
      load: async (signal) => ({ decisions: policyDecisions(await loadPolicyBoard(signal)) }),
    },
    {
      area: 'standout',
      visible: readsStandout,
      load: async (signal) => ({ decisions: standoutDecisions(await loadWaitingStandouts(signal)) }),
    },
  ]
}

export async function loadDecisions(
  session: Session,
  recruiting: RecruitingClient,
  signal: AbortSignal,
): Promise<DecisionsResult> {
  const sources = decisionSources(session, recruiting).filter((source) => source.visible(session))
  const [settled, work] = await Promise.all([
    Promise.allSettled(sources.map((source) => source.load(signal))),
    loadWork(signal).catch(() => null),
  ])
  const decisions: Decision[] = []
  const failed: DecisionArea[] = []
  const caring: Caring = {}
  const live: LiveRun[] = []
  settled.forEach((result, index) => {
    const source = sources[index]
    if (!source) return
    if (result.status === 'rejected') {
      failed.push(source.area)
      return
    }
    decisions.push(...result.value.decisions)
    if (result.value.live) live.push(...result.value.live)
    const area = source.area as CaringArea
    if (result.value.caring !== undefined && caringAreas.includes(area)) caring[area] = result.value.caring
  })
  return { decisions, failed, caring, work, live }
}

let inflight: { session: Session; recruiting: RecruitingClient; promise: Promise<DecisionsResult> } | null =
  null

export function joinDecisions(session: Session, recruiting: RecruitingClient): Promise<DecisionsResult> {
  if (inflight && inflight.session === session && inflight.recruiting === recruiting) return inflight.promise
  const promise = loadDecisions(session, recruiting, new AbortController().signal).finally(() => {
    if (inflight?.promise === promise) inflight = null
  })
  inflight = { session, recruiting, promise }
  return promise
}
