import type { Decision } from './decisions.js'

export type Urgency = 'today' | 'week' | 'later'

export type Ranked = { decision: Decision; due: string | null; overdue: boolean; urgency: Urgency }

export type Grouped = {
  hero: Ranked | null
  groups: { urgency: Urgency; items: Ranked[] }[]
}

const zone = 'America/Sao_Paulo'
const weekDays = 7

export function calendarDay(now: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now)
  const pick = (type: string) => parts.find((part) => part.type === type)?.value ?? ''
  return `${pick('year')}-${pick('month')}-${pick('day')}`
}

const day = (value: string) => value.slice(0, 10)

function addDays(value: string, days: number): string {
  const date = new Date(`${value}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

function monthEnd(value: string): string {
  const date = new Date(`${value.slice(0, 7)}-01T00:00:00Z`)
  date.setUTCMonth(date.getUTCMonth() + 1, 0)
  return date.toISOString().slice(0, 10)
}

export function dueOf(decision: Decision): string | null {
  switch (decision.area) {
    case 'enter_and_leave':
      return decision.step?.dueDate ? day(decision.step.dueDate) : decision.request.anchorDate
    case 'probation':
      return decision.period.endsOn
    case 'performance':
      return 'proposal' in decision ? decision.proposal.opensOn : decision.cycle.calibrationOn
    case 'climate':
      return 'survey' in decision ? decision.survey.opensOn : null
    case 'time_off':
      return 'card' in decision ? decision.card.startDate : null
    case 'time_clock':
      return monthEnd(decision.adjustment.date)
    case 'listening':
      return 'report' in decision ? day(decision.report.receivedOn) : day(decision.conduct.heldAt)
    default:
      return null
  }
}

const flaggedOverdue = (decision: Decision) => decision.area === 'probation' && decision.period.overdue

export function rank(decision: Decision, today: string): Ranked {
  const due = dueOf(decision)
  const overdue = flaggedOverdue(decision) || (due !== null && due < today)
  const urgency: Urgency =
    overdue || due === today ? 'today' : due !== null && due <= addDays(today, weekDays) ? 'week' : 'later'
  return { decision, due, overdue, urgency }
}

function compare(left: Ranked, right: Ranked): number {
  if (left.overdue !== right.overdue) return left.overdue ? -1 : 1
  if (left.due === right.due) return 0
  if (left.due === null) return 1
  if (right.due === null) return -1
  return left.due.localeCompare(right.due)
}

export const urgencies: readonly Urgency[] = ['today', 'week', 'later']

export function groupByUrgency(decisions: readonly Decision[], today: string): Grouped {
  const ranked = decisions.map((decision) => rank(decision, today))
  const sorted = [...ranked].sort(compare)
  const hero = sorted[0] ?? null
  const rest = hero ? ranked.filter((item) => item !== hero) : ranked
  return {
    hero,
    groups: urgencies
      .map((urgency) => ({ urgency, items: rest.filter((item) => item.urgency === urgency).sort(compare) }))
      .filter((group) => group.items.length > 0),
  }
}

export function daysLate(due: string, today: string): number {
  const ms = new Date(`${today}T00:00:00Z`).getTime() - new Date(`${due}T00:00:00Z`).getTime()
  return Math.max(0, Math.round(ms / 86_400_000))
}
