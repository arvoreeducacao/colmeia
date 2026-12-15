import { interpolate } from '../i18n/format.js'
import { messages } from './messages.js'

const iso = /^(\d{4})-(\d{2})-(\d{2})$/

export type DateParts = { year: number; month: number; day: number }

export type DateRange = { start: string | null; end: string | null }

export type Bounds = { min?: string; max?: string }

const pad = (value: number, size = 2) => String(value).padStart(size, '0')

export function toIso({ year, month, day }: DateParts): string {
  return `${pad(year, 4)}-${pad(month)}-${pad(day)}`
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

export function parseIso(value: string | null | undefined): DateParts | null {
  const match = value ? iso.exec(value) : null
  if (!match) return null
  const parts = { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) }
  if (parts.month < 1 || parts.month > 12 || parts.day < 1) return null
  return parts.day > daysInMonth(parts.year, parts.month) ? null : parts
}

function fromUtc(date: Date): string {
  return toIso({ year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() })
}

function utc(value: string): Date {
  const parts = parseIso(value)
  if (!parts) throw new RangeError(`Not a calendar date: ${value}`)
  return new Date(Date.UTC(parts.year, parts.month - 1, parts.day))
}

export function addDays(value: string, days: number): string {
  const date = utc(value)
  date.setUTCDate(date.getUTCDate() + days)
  return fromUtc(date)
}

export function addMonths(value: string, months: number): string {
  const parts = parseIso(value)
  if (!parts) throw new RangeError(`Not a calendar date: ${value}`)
  const index = parts.year * 12 + parts.month - 1 + months
  const year = Math.floor(index / 12)
  const month = index - year * 12 + 1
  return toIso({ year, month, day: Math.min(parts.day, daysInMonth(year, month)) })
}

export function weekday(value: string): number {
  return utc(value).getUTCDay()
}

export function startOfMonth(value: string): string {
  return `${value.slice(0, 8)}01`
}

export function endOfMonth(value: string): string {
  const parts = parseIso(value)
  if (!parts) throw new RangeError(`Not a calendar date: ${value}`)
  return toIso({ ...parts, day: daysInMonth(parts.year, parts.month) })
}

export const startOfWeek = (value: string) => addDays(value, -weekday(value))

export const endOfWeek = (value: string) => addDays(value, 6 - weekday(value))

export function localToday(now = new Date()): string {
  return toIso({ year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() })
}

export type MonthCell = { key: string; day: string | null }

export function monthWeeks(year: number, month: number): MonthCell[][] {
  const first = toIso({ year, month, day: 1 })
  const lead = weekday(first)
  const total = daysInMonth(year, month)
  const size = Math.ceil((lead + total) / 7) * 7
  const cells = Array.from({ length: size }, (_, position): MonthCell => {
    const day = position - lead + 1
    return day >= 1 && day <= total
      ? { key: toIso({ year, month, day }), day: toIso({ year, month, day }) }
      : { key: `blank-${position}`, day: null }
  })
  return Array.from({ length: size / 7 }, (_, week) => cells.slice(week * 7, week * 7 + 7))
}

export function formatBr(value: string | null | undefined): string {
  const parts = parseIso(value)
  return parts ? `${pad(parts.day)}/${pad(parts.month)}/${pad(parts.year, 4)}` : ''
}

export function parseBr(text: string): string | null {
  const trimmed = text.trim()
  const separated = /^(\d{1,2})[/.\-\s](\d{1,2})[/.\-\s](\d{2}|\d{4})$/.exec(trimmed)
  const compact = /^(\d{2})(\d{2})(\d{4})$/.exec(trimmed)
  const match = separated ?? compact
  if (!match) return null
  const yearText = match[3] ?? ''
  const year = yearText.length === 2 ? 2000 + Number(yearText) : Number(yearText)
  const parts = { year, month: Number(match[2]), day: Number(match[1]) }
  return parseIso(toIso(parts)) ? toIso(parts) : null
}

export function outOfBounds(value: string, { min, max }: Bounds): 'before' | 'after' | null {
  if (min && value < min) return 'before'
  if (max && value > max) return 'after'
  return null
}

export function clampDate(value: string, { min, max }: Bounds): string {
  if (min && value < min) return min
  if (max && value > max) return max
  return value
}

export function boundsError(value: string, bounds: Bounds): string | null {
  const side = outOfBounds(value, bounds)
  if (side === 'before') return interpolate(messages.date.beforeMin, { date: formatBr(bounds.min) })
  if (side === 'after') return interpolate(messages.date.afterMax, { date: formatBr(bounds.max) })
  return null
}

export function monthTitle(value: string): string {
  const parts = parseIso(value)
  if (!parts) return ''
  return interpolate(messages.date.monthTitle, {
    month: messages.date.months[parts.month - 1] ?? '',
    year: parts.year,
  })
}

export function dayLabel(value: string): string {
  const parts = parseIso(value)
  if (!parts) return ''
  return interpolate(messages.date.dayLabel, {
    weekday: messages.date.weekdays[weekday(value)] ?? '',
    day: parts.day,
    month: messages.date.months[parts.month - 1] ?? '',
    year: parts.year,
  })
}

export function gridKey(key: string, focused: string, shiftKey = false): string | null {
  switch (key) {
    case 'ArrowLeft':
      return addDays(focused, -1)
    case 'ArrowRight':
      return addDays(focused, 1)
    case 'ArrowUp':
      return addDays(focused, -7)
    case 'ArrowDown':
      return addDays(focused, 7)
    case 'Home':
      return startOfWeek(focused)
    case 'End':
      return endOfWeek(focused)
    case 'PageUp':
      return addMonths(focused, shiftKey ? -12 : -1)
    case 'PageDown':
      return addMonths(focused, shiftKey ? 12 : 1)
    default:
      return null
  }
}

export function pickDay(
  range: DateRange,
  day: string,
  phase: 'start' | 'end',
): { range: DateRange; done: boolean } {
  if (phase === 'start') {
    if (range.end !== null && day <= range.end) return { range: { start: day, end: range.end }, done: true }
    return { range: { start: day, end: null }, done: false }
  }
  if (!range.start || day < range.start) return { range: { start: day, end: null }, done: false }
  return { range: { start: range.start, end: day }, done: true }
}

export function inRange(day: string, range: DateRange): boolean {
  return range.start !== null && range.end !== null && day >= range.start && day <= range.end
}
