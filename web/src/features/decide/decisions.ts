import type { Session } from '../../session/session.js'
import { type AdmissionRequest, loadAdmission, loadAdmissions, type StepView } from '../admission/api.js'
import { canRunAdmissions } from '../admission/feature.js'
import { loadSurveys, managesClimate, type SurveySummary } from '../climate/climate-api.js'
import { type ConductAlert, type LeaderSummary, loadConductAlerts, loadLeaders } from '../leadership/api.js'
import { followsLeaders } from '../leadership/feature.js'
import { loadReports, type ReportSummary } from '../listening/api.js'
import { receivesReports } from '../listening/feature.js'
import { needsAnswer } from '../listening/view.js'
import type { RecruitingClient } from '../recruiting/api/client.js'
import type { OpeningRow } from '../recruiting/api/schemas.js'
import { canFollowReviews } from '../reviews/feature.js'
import { loadProbationList, type ProbationSummary } from '../reviews/probation-api.js'
import { loadBoard, type PendingCard } from '../time/api.js'
import { canSeeCompanyBoard } from '../time/people-time-off-page.js'

export const decisionAreas = [
  'openings',
  'enter_and_leave',
  'probation',
  'leadership',
  'climate',
  'time_off',
  'listening',
] as const
export type DecisionArea = (typeof decisionAreas)[number]

export type DecisionFact = { text: string; tone?: 'ai' | 'risk' }

export type Decision =
  | { area: 'openings'; id: string; opening: OpeningRow; summary: string }
  | { area: 'enter_and_leave'; id: string; request: AdmissionRequest; step: StepView | null }
  | { area: 'probation'; id: string; period: ProbationSummary }
  | { area: 'leadership'; id: string; leader: LeaderSummary; people: number; days: number }
  | { area: 'leadership'; id: string; conduct: ConductAlert }
  | { area: 'climate'; id: string; survey: SurveySummary }
  | { area: 'time_off'; id: string; card: PendingCard }
  | { area: 'listening'; id: string; report: ReportSummary }

export type DecisionsResult = { decisions: Decision[]; failed: DecisionArea[] }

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

export function countByArea(decisions: readonly Decision[]): Record<DecisionArea, number> {
  const counts = Object.fromEntries(decisionAreas.map((area) => [area, 0])) as Record<DecisionArea, number>
  for (const decision of decisions) counts[decision.area] += 1
  return counts
}

type Source = {
  area: DecisionArea
  visible: (session: Session) => boolean
  load: (signal: AbortSignal) => Promise<Decision[]>
}

async function admissionsDecisions(signal: AbortSignal): Promise<Decision[]> {
  const { requests } = await loadAdmissions(signal)
  const open = requests.filter((request) => openRequestStatuses.includes(request.status))
  const decisions = await Promise.all(
    open.map(async (request) => {
      if (request.status === 'awaiting_plan_approval') return admissionDecision(request, null)
      const view = await loadAdmission(request.id, signal)
      return admissionDecision(request, view.steps)
    }),
  )
  return decisions.filter((decision): decision is Decision => decision !== null)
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
        return openingDecisions([...draft.openings, ...open.openings])
      },
    },
    { area: 'enter_and_leave', visible: canRunAdmissions, load: admissionsDecisions },
    {
      area: 'probation',
      visible: canFollowReviews,
      load: async (signal) => probationDecisions(await loadProbationList('open', session)(signal)),
    },
    {
      area: 'leadership',
      visible: followsLeaders,
      load: async (signal) => {
        const [leaders, conduct] = await Promise.all([
          loadLeaders('month', signal),
          loadConductAlerts(signal),
        ])
        return leadershipDecisions(leaders.leaders, conduct)
      },
    },
    {
      area: 'climate',
      visible: managesClimate,
      load: async (signal) => climateDecisions(await loadSurveys(session)(signal)),
    },
    {
      area: 'time_off',
      visible: canSeeCompanyBoard,
      load: async (signal) => timeOffDecisions((await loadBoard({ scope: 'company' })(signal)).pending),
    },
    {
      area: 'listening',
      visible: receivesReports,
      load: async (signal) => listeningDecisions(await loadReports(signal)),
    },
  ]
}

export async function loadDecisions(
  session: Session,
  recruiting: RecruitingClient,
  signal: AbortSignal,
): Promise<DecisionsResult> {
  const sources = decisionSources(session, recruiting).filter((source) => source.visible(session))
  const settled = await Promise.allSettled(sources.map((source) => source.load(signal)))
  const decisions: Decision[] = []
  const failed: DecisionArea[] = []
  settled.forEach((result, index) => {
    const source = sources[index]
    if (!source) return
    if (result.status === 'fulfilled') decisions.push(...result.value)
    else failed.push(source.area)
  })
  return { decisions, failed }
}
