import type { Session } from '../../session/session.js'
import {
  type CycleProposal as GoalCycleProposal,
  type GoalAlert,
  loadOverview as loadGoalsOverview,
  managesGoals,
} from '../goals/api.js'
import { pendingAlerts } from '../goals/view.js'
import { type AdmissionRequest, loadAdmission, loadAdmissions, type StepView } from '../admission/api.js'
import { canRunAdmissions } from '../admission/feature.js'
import { loadSurveys, managesClimate, type SurveySummary } from '../climate/climate-api.js'
import { type Finding, loadInsights, readsIndicators } from '../indicators/api.js'
import { pendingFindings } from '../indicators/view.js'
import { type ConductAlert, type LeaderSummary, loadConductAlerts, loadLeaders } from '../leadership/api.js'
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
import type { OpeningRow } from '../recruiting/api/schemas.js'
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
import { loadBoard, type PendingCard } from '../time/api.js'
import { canSeeCompanyBoard } from '../time/people-time-off-page.js'
import { loadWork, type Work } from './work-api.js'

export const decisionAreas = [
  'openings',
  'enter_and_leave',
  'probation',
  'performance',
  'goals',
  'leadership',
  'climate',
  'time_off',
  'listening',
  'indicators',
  'policies',
] as const
export type DecisionArea = (typeof decisionAreas)[number]

export type DecisionFact = { text: string; tone?: 'ai' | 'risk' }

export type Decision =
  | { area: 'openings'; id: string; opening: OpeningRow; summary: string }
  | { area: 'enter_and_leave'; id: string; request: AdmissionRequest; step: StepView | null }
  | { area: 'probation'; id: string; period: ProbationSummary }
  | { area: 'performance'; id: string; proposal: Proposal }
  | { area: 'performance'; id: string; cycle: Cycle; suggestions: number }
  | { area: 'goals'; id: string; cycleProposal: GoalCycleProposal }
  | { area: 'goals'; id: string; alert: GoalAlert }
  | { area: 'leadership'; id: string; leader: LeaderSummary; people: number; days: number }
  | { area: 'leadership'; id: string; conduct: ConductAlert }
  | { area: 'climate'; id: string; survey: SurveySummary }
  | { area: 'time_off'; id: string; card: PendingCard }
  | { area: 'listening'; id: string; report: ReportSummary }
  | { area: 'indicators'; id: string; finding: Finding }
  | { area: 'policies'; id: string; notice: Notice }
  | { area: 'policies'; id: string; suggestion: Suggestion }

export const caringAreas = ['openings', 'enter_and_leave', 'probation', 'climate'] as const
export type CaringArea = (typeof caringAreas)[number]
export type Caring = Partial<Record<CaringArea, number>>

export type DecisionsResult = {
  decisions: Decision[]
  failed: DecisionArea[]
  caring: Caring
  work: Work | null
}

const openRequestStatuses: readonly AdmissionRequest['status'][] = [
  'planning',
  'awaiting_plan_approval',
  'running',
]

export function openingDecisions(rows: readonly OpeningRow[]): Decision[] {
  const seen = new Set<string>()
  return rows.flatMap((opening) => {
    if (opening.now?.kind !== 'waiting_on_you' || seen.has(opening.id)) return []
    seen.add(opening.id)
    return [{ area: 'openings', id: `opening:${opening.id}`, opening, summary: opening.now.summary }]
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
): Decision | null {
  if (request.status === 'awaiting_plan_approval') {
    return { area: 'enter_and_leave', id: `admission:${request.id}`, request, step: null }
  }
  const step = steps ? pendingStep(steps) : null
  return step ? { area: 'enter_and_leave', id: `admission:${request.id}`, request, step } : null
}

export function probationDecisions(periods: readonly ProbationSummary[]): Decision[] {
  return periods
    .filter((period) => period.waitingDecision)
    .map((period) => ({ area: 'probation', id: `probation:${period.id}`, period }))
}

export function leadershipDecisions(
  leaders: readonly LeaderSummary[],
  conduct: readonly ConductAlert[],
): Decision[] {
  const unseen: Decision[] = conduct
    .filter((alert) => alert.seenAt === null)
    .map((alert) => ({ area: 'leadership', id: `conduct:${alert.id}`, conduct: alert }))
  const quiet: Decision[] = leaders.flatMap((leader) =>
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
  return [...unseen, ...quiet]
}

export function climateDecisions(surveys: readonly SurveySummary[]): Decision[] {
  return surveys
    .filter((survey) => survey.status === 'draft')
    .map((survey) => ({ area: 'climate', id: `survey:${survey.id}`, survey }))
}

export function timeOffDecisions(cards: readonly PendingCard[]): Decision[] {
  return cards
    .filter((card) => card.canDecide)
    .map((card) => ({ area: 'time_off', id: `time-off:${card.id}`, card }))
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

export function goalDecisions(proposal: GoalCycleProposal | null, alerts: readonly GoalAlert[]): Decision[] {
  const pending: Decision[] = pendingAlerts(alerts).map((alert) => ({
    area: 'goals',
    id: `goal-alert:${alert.id}`,
    alert,
  }))
  return proposal ? [{ area: 'goals', id: 'goals:proposal', cycleProposal: proposal }, ...pending] : pending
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

export function countByArea(decisions: readonly Decision[]): Record<DecisionArea, number> {
  const counts = Object.fromEntries(decisionAreas.map((area) => [area, 0])) as Record<DecisionArea, number>
  for (const decision of decisions) counts[decision.area] += 1
  return counts
}

type Loaded = { decisions: Decision[]; caring?: number }

type Source = {
  area: DecisionArea
  visible: (session: Session) => boolean
  load: (signal: AbortSignal) => Promise<Loaded>
}

async function admissionsDecisions(signal: AbortSignal): Promise<Loaded> {
  const { requests } = await loadAdmissions(signal)
  const open = requests.filter((request) => openRequestStatuses.includes(request.status))
  const caring = open.filter((request) => request.status !== 'awaiting_plan_approval').length
  const decisions = await Promise.all(
    open.map(async (request) => {
      if (request.status === 'awaiting_plan_approval') return admissionDecision(request, null)
      const view = await loadAdmission(request.id, signal)
      return admissionDecision(request, view.steps)
    }),
  )
  return { decisions: decisions.filter((decision): decision is Decision => decision !== null), caring }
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
    { area: 'enter_and_leave', visible: canRunAdmissions, load: admissionsDecisions },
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
      area: 'goals',
      visible: managesGoals,
      load: async (signal) => {
        const overview = await loadGoalsOverview(signal)
        return { decisions: goalDecisions(overview.proposal, overview.alerts) }
      },
    },
    {
      area: 'leadership',
      visible: followsLeaders,
      load: async (signal) => {
        const [leaders, conduct] = await Promise.all([
          loadLeaders('month', signal),
          loadConductAlerts(signal),
        ])
        return { decisions: leadershipDecisions(leaders.leaders, conduct) }
      },
    },
    {
      area: 'climate',
      visible: managesClimate,
      load: async (signal) => {
        const surveys = await loadSurveys(session)(signal)
        return {
          decisions: climateDecisions(surveys),
          caring: surveys.filter((survey) => survey.status === 'open').length,
        }
      },
    },
    {
      area: 'time_off',
      visible: canSeeCompanyBoard,
      load: async (signal) => ({
        decisions: timeOffDecisions((await loadBoard({ scope: 'company' })(signal)).pending),
      }),
    },
    {
      area: 'listening',
      visible: receivesReports,
      load: async (signal) => ({ decisions: listeningDecisions(await loadReports(signal)) }),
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
  settled.forEach((result, index) => {
    const source = sources[index]
    if (!source) return
    if (result.status === 'rejected') {
      failed.push(source.area)
      return
    }
    decisions.push(...result.value.decisions)
    const area = source.area as CaringArea
    if (result.value.caring !== undefined && caringAreas.includes(area)) caring[area] = result.value.caring
  })
  return { decisions, failed, caring, work }
}
