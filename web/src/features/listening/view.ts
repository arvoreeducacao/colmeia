import type { Status } from '../../ui/status-dot.js'
import type { ReportSummary } from './api.js'

export const timeZone = 'America/Sao_Paulo'

export type ListFilter = 'open' | 'closed' | 'all'
export type Situation = 'new' | 'waiting' | 'in_review' | 'closed'

export const situationOf = (report: Pick<ReportSummary, 'status' | 'lastMessageFrom'>): Situation => {
  if (report.status === 'closed') return 'closed'
  if (report.status === 'received') return 'new'
  return report.lastMessageFrom === 'reporter' ? 'waiting' : 'in_review'
}

export const needsAnswer = (report: Pick<ReportSummary, 'status' | 'lastMessageFrom'>) => {
  const situation = situationOf(report)
  return situation === 'new' || situation === 'waiting'
}

export const situationDot: Record<Situation, Status> = {
  new: 'person',
  waiting: 'warn',
  in_review: 'ok',
  closed: 'idle',
}

const dayKey = (date: Date) => new Intl.DateTimeFormat('en-CA', { timeZone }).format(date)

const dayNumber = (key: string) => Date.parse(`${key}T12:00:00Z`) / (24 * 60 * 60 * 1000)

export const waitingSince = (report: ReportSummary): string =>
  report.status === 'received'
    ? report.receivedOn
    : report.lastMessageAt
      ? dayKey(new Date(report.lastMessageAt))
      : report.receivedOn

export const daysSince = (calendarDay: string, now: Date = new Date()) =>
  Math.max(0, Math.round(dayNumber(dayKey(now)) - dayNumber(calendarDay)))

const rank: Record<Situation, number> = { new: 0, waiting: 0, in_review: 1, closed: 2 }

export function sortReports(reports: readonly ReportSummary[]): ReportSummary[] {
  return [...reports].sort((a, b) => {
    const left = situationOf(a)
    const right = situationOf(b)
    if (rank[left] !== rank[right]) return rank[left] - rank[right]
    if (left === 'closed') return (b.closedAt ?? '').localeCompare(a.closedAt ?? '')
    if (rank[left] === 0) return waitingSince(a).localeCompare(waitingSince(b))
    return (b.lastMessageAt ?? b.receivedOn).localeCompare(a.lastMessageAt ?? a.receivedOn)
  })
}

export const compactProtocol = (text: string) => text.replace(/[^a-z0-9]/gi, '').toUpperCase()

export function filterReports(reports: readonly ReportSummary[], filter: ListFilter, query: string) {
  const code = compactProtocol(query)
  return reports.filter(
    (report) =>
      (filter === 'all' || (filter === 'closed') === (report.status === 'closed')) &&
      (!code || compactProtocol(report.protocol).includes(code)),
  )
}

export function countByFilter(reports: readonly ReportSummary[]): Record<ListFilter, number> {
  const closed = reports.filter((report) => report.status === 'closed').length
  return { open: reports.length - closed, closed, all: reports.length }
}

export function relativeDay(iso: string, now: Date = new Date()): string {
  const date = new Date(iso)
  const days = Math.round(dayNumber(dayKey(now)) - dayNumber(dayKey(date)))
  if (days === 0) return `hoje, ${hourOf(iso)}`
  if (days === 1) return `ontem, ${hourOf(iso)}`
  return new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'short', timeZone })
    .format(date)
    .replace('.', '')
}

export const hourOf = (iso: string) =>
  new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone }).format(new Date(iso))

export const dayOf = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date(iso))
