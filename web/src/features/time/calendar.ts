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

export function showsDayNumber(date: BoardDate, index: number): boolean {
  if (index === 0 || date.holiday) return true
  return new Date(`${date.date}T12:00:00Z`).getUTCDay() === 1
}

export type BarLook = 'ok' | 'pend' | 'conf' | 'off'

export function barLook(item: BoardItem): BarLook {
  if (item.status === 'pending') return item.belowMinimum ? 'conf' : 'pend'
  return item.kind === 'vacation' ? 'ok' : 'off'
}
