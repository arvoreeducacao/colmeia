import type { Board } from './api.js'

export type BoardDate = Board['dates'][number]
export type BoardItem = Board['people'][number]['items'][number]

export type RowCell =
  { type: 'day'; date: BoardDate } | { type: 'item'; item: BoardItem; span: number; first: BoardDate }

export function rowCells(dates: readonly BoardDate[], items: readonly BoardItem[]): RowCell[] {
  const sorted = [...items].sort((a, b) => a.startDate.localeCompare(b.startDate))
  const cells: RowCell[] = []
  let index = 0
  while (index < dates.length) {
    const date = dates[index] as BoardDate
    const item = sorted.find(
      (candidate) => candidate.startDate <= date.date && candidate.endDate >= date.date,
    )
    if (!item) {
      cells.push({ type: 'day', date })
      index += 1
      continue
    }
    let end = index
    while (end + 1 < dates.length && (dates[end + 1] as BoardDate).date <= item.endDate) end += 1
    cells.push({ type: 'item', item, span: end - index + 1, first: date })
    sorted.splice(sorted.indexOf(item), 1)
    index = end + 1
  }
  return cells
}

export function dayClass(date: BoardDate): string | undefined {
  if (date.holiday) return 'tf-hol'
  return date.rest ? 'tf-we' : undefined
}

const weekdayInitials = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'] as const

export function weekdayInitial(date: string): string {
  return weekdayInitials[new Date(`${date}T12:00:00Z`).getUTCDay()] ?? ''
}

export type MonthSpan = { month: string; label: string; span: number }

const monthName = new Intl.DateTimeFormat('pt-BR', { month: 'long', timeZone: 'UTC' })

export function monthSpans(dates: readonly BoardDate[]): MonthSpan[] {
  const spans: MonthSpan[] = []
  for (const date of dates) {
    const month = date.date.slice(0, 7)
    const last = spans.at(-1)
    if (last && last.month === month) last.span += 1
    else spans.push({ month, label: monthName.format(new Date(`${date.date}T12:00:00Z`)), span: 1 })
  }
  return spans
}

export function hasAnyItem(people: readonly { items: readonly unknown[] }[]): boolean {
  return people.some((person) => person.items.length > 0)
}

export type AwayDay = { date: string; present: number; low: boolean }

export function awayDays(
  coverage: readonly { date: string; present: number | null }[],
  teamSize: number,
  minimum: number | null,
): Map<string, AwayDay> {
  const days = new Map<string, AwayDay>()
  for (const day of coverage) {
    if (day.present === null || day.present >= teamSize) continue
    days.set(day.date, {
      date: day.date,
      present: day.present,
      low: minimum !== null && day.present < minimum,
    })
  }
  return days
}

export type BarLook = 'ok' | 'pend' | 'conf' | 'off'

export function barLook(item: BoardItem): BarLook {
  if (item.status === 'pending') return item.belowMinimum ? 'conf' : 'pend'
  return item.kind === 'vacation' ? 'ok' : 'off'
}
