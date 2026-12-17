import type { Status } from '../../ui/status-dot.js'
import type { Goal, GoalAlert } from './api.js'
import { goalsMessages as t } from './messages.js'

export const riskDot = (reason: NonNullable<Goal['risk']>): Status => (reason === 'behind' ? 'warn' : 'risk')

export function dotOf(goal: Goal): Status {
  if (goal.status === 'drafting') return 'agent'
  if (goal.status === 'to_approve') return 'warn'
  if (goal.status === 'active') return goal.risk ? riskDot(goal.risk) : 'ok'
  return 'idle'
}

export function situation(goal: Goal): string {
  if (goal.status !== 'active') return t.status[goal.status]
  if (goal.risk) return t.risk[goal.risk]
  return goal.confidence ? t.confidence[goal.confidence] : t.status.active
}

export type TeamGroup = { id: string; name: string; goals: Goal[] }

export function teamGroups(goals: readonly Goal[]): TeamGroup[] {
  const groups = new Map<string, TeamGroup>()
  for (const goal of goals) {
    if (goal.kind !== 'team' || !goal.team) continue
    const group = groups.get(goal.team.id) ?? { id: goal.team.id, name: goal.team.name, goals: [] }
    group.goals.push(goal)
    groups.set(goal.team.id, group)
  }
  const atRisk = (group: TeamGroup) => group.goals.some((goal) => goal.risk !== null)
  return [...groups.values()].sort(
    (a, b) => Number(atRisk(b)) - Number(atRisk(a)) || a.name.localeCompare(b.name, 'pt-BR'),
  )
}

export function mineSections(goals: readonly Goal[], personId: string, reportIds: readonly string[]) {
  const reports = new Set(reportIds)
  const toApprove = teamGroups(goals.filter((goal) => goal.canApprove))
  const toUpdate = goals.filter((goal) => goal.status === 'active' && goal.owner?.id === personId)
  const team = goals.filter(
    (goal) => goal.kind === 'person' && goal.person !== null && reports.has(goal.person.id),
  )
  return { toApprove, toUpdate, team }
}

export const pendingAlerts = (alerts: readonly GoalAlert[]) =>
  alerts.filter((alert) => alert.status === 'proposed')

export const percent = (value: number) => `${Math.round(value)}%`
