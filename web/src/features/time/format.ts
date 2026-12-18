import { formatCalendarDate } from '../../i18n/format.js'

export function formatClock(minutes: number): string {
  const safe = Math.max(0, Math.floor(minutes))
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, '0')}`
}

export function formatHours(minutes: number): string {
  const safe = Math.abs(Math.round(minutes))
  const hours = Math.floor(safe / 60)
  const rest = safe % 60
  if (hours === 0) return `${rest}min`
  return rest === 0 ? `${hours}h` : `${hours}h${String(rest).padStart(2, '0')}`
}

export function formatBalance(minutes: number): string {
  if (minutes === 0) return '0h'
  return `${minutes > 0 ? '+' : '−'}${formatHours(minutes)}`
}

export function shortDate(date: string): string {
  return formatCalendarDate(date, 'short')
}

export function dayNumber(date: string): string {
  return String(Number(date.slice(8, 10)))
}

export function weekdayIndex(date: string): number {
  return new Date(`${date}T12:00:00Z`).getUTCDay()
}

export function monthLabel(month: string): string {
  const label = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${month}-01T12:00:00Z`),
  )
  return label.charAt(0).toUpperCase() + label.slice(1)
}

export function shiftMonth(month: string, delta: number): string {
  const date = new Date(`${month}-01T12:00:00Z`)
  date.setUTCMonth(date.getUTCMonth() + delta)
  return date.toISOString().slice(0, 7)
}

export function localTimeOf(iso: string, timeZone = 'America/Sao_Paulo'): string {
  return new Intl.DateTimeFormat('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone,
  }).format(new Date(iso))
}

export function monthsBetween(from: string, to: string): string {
  const first = new Intl.DateTimeFormat('pt-BR', { month: 'long', timeZone: 'UTC' }).format(
    new Date(`${from}T12:00:00Z`),
  )
  const last = new Intl.DateTimeFormat('pt-BR', { month: 'long', timeZone: 'UTC' }).format(
    new Date(`${to}T12:00:00Z`),
  )
  return first === last ? first : `${first} e ${last}`
}

const shortMonths = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']

export function dayMonth(date: string): string {
  return `${dayNumber(date)}/${shortMonths[Number(date.slice(5, 7)) - 1]}`
}

export function rangeEnds(from: string, to: string): { from: string; to: string } {
  return { from: from.slice(0, 7) === to.slice(0, 7) ? dayNumber(from) : dayMonth(from), to: dayMonth(to) }
}

export function rangeLabel(from: string, to: string): string {
  if (from === to) return dayMonth(from)
  const ends = rangeEnds(from, to)
  return `${ends.from} a ${ends.to}`
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000) + 1
}

export function todayIn(timeZone = 'America/Sao_Paulo', now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone,
  }).format(now)
}

export function listJoin(items: readonly string[]): string {
  if (items.length <= 1) return items.join('')
  return `${items.slice(0, -1).join(', ')} e ${items.at(-1)}`
}

export function formatDuration(minutes: number): string {
  const safe = Math.abs(Math.round(minutes))
  const hours = Math.floor(safe / 60)
  const rest = safe % 60
  if (hours === 0) return `${rest} min`
  return rest === 0 ? `${hours} h` : `${hours} h ${String(rest).padStart(2, '0')}`
}

export function formatDurationLong(minutes: number): string {
  const safe = Math.abs(Math.round(minutes))
  const hours = Math.floor(safe / 60)
  const rest = safe % 60
  if (hours === 0) return `${rest} min`
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`
}

export function formatSignedDuration(minutes: number): string {
  if (Math.round(minutes) === 0) return '0'
  return `${minutes > 0 ? '+' : '−'}${formatDuration(minutes)}`
}

export function longDate(date: string): string {
  const text = new Intl.DateTimeFormat('pt-BR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  })
    .format(new Date(`${date}T12:00:00Z`))
    .replace('-feira', '')
  return text.charAt(0).toLocaleUpperCase('pt-BR') + text.slice(1)
}

export function dayAndMonth(date: string): string {
  return new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(
    new Date(`${date}T12:00:00Z`),
  )
}

export function numericDate(date: string): string {
  return `${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(0, 4)}`
}

export function lastDayOfMonth(month: string): string {
  const date = new Date(`${month}-01T12:00:00Z`)
  date.setUTCMonth(date.getUTCMonth() + 1, 0)
  return date.toISOString().slice(0, 10)
}

export function lastWorkingDay(month: string): string {
  const date = new Date(`${lastDayOfMonth(month)}T12:00:00Z`)
  while (date.getUTCDay() === 0 || date.getUTCDay() === 6) date.setUTCDate(date.getUTCDate() - 1)
  return date.toISOString().slice(0, 10)
}
