import { interpolate } from '../../i18n/format.js'
import type { Pay } from './api/schemas.js'
import { messages } from './messages.js'

export const locale = 'pt-BR'

const formatWords = messages.format

const integer = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 })
const oneDecimal = new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const weekday = new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' })
const month = new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'UTC' })
const localMonth = new Intl.DateTimeFormat(locale, { month: 'short' })
const clock = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' })

const stripDot = (text: string) => text.replace(/\.$/, '')

export function formatNumber(value: number): string {
  return integer.format(value)
}

export function formatScore(value: number): string {
  return oneDecimal.format(value)
}

export function formatCriterionScore(value: number): string {
  return Number.isInteger(value) ? integer.format(value) : oneDecimal.format(value)
}

export function formatMoney(value: number): string {
  return `R$ ${integer.format(value)}`
}

export function formatPay(pay: Pay): string {
  const base =
    pay.max === null || pay.max === pay.min
      ? formatMoney(pay.min)
      : `${formatMoney(pay.min)} ${formatWords.rangeJoin} ${integer.format(pay.max)}`
  return pay.commission ? `${base} + ${formatWords.commission}` : base
}

export function formatDueDate(date: string): string {
  const day = new Date(`${date}T00:00:00Z`)
  return `${stripDot(weekday.format(day))}, ${day.getUTCDate()}/${stripDot(month.format(day))}`
}

export function localDate(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)
}

export function daysLate(dueDate: string | null, now: Date): number {
  if (!dueDate) return 0
  return Math.max(0, daysBetween(dueDate, localDate(now)))
}

export function daysSince(at: string, now: Date): number {
  return Math.max(0, daysBetween(localDate(new Date(at)), localDate(now)))
}

export function formatRelativeTime(at: string, now: Date): string {
  const then = new Date(at)
  const minutes = Math.floor((now.getTime() - then.getTime()) / 60_000)
  if (minutes < 1) return formatWords.justNow
  if (minutes < 60) return `${minutes} ${formatWords.minutes}`
  const days = daysBetween(localDate(then), localDate(now))
  if (days === 0) return `${Math.floor(minutes / 60)} ${formatWords.hours}`
  if (days === 1) return formatWords.yesterday
  return `${then.getDate()}/${stripDot(localMonth.format(then))}`
}

export function formatWaited(at: string, now: Date): string {
  const minutes = Math.floor((now.getTime() - Date.parse(at)) / 60_000)
  if (minutes < 1) return ''
  const time = formatRelativeTime(at, now)
  return interpolate(daysSince(at, now) === 0 ? formatWords.waited : formatWords.waitingSince, { time })
}

export function formatDay(at: string): string {
  const then = new Date(at)
  return `${then.getDate()}/${stripDot(localMonth.format(then))}`
}

export function formatClock(at: Date): string {
  return clock.format(at)
}

export function formatClockOrDay(at: string, now: Date): string {
  const then = new Date(at)
  if (localDate(then) === localDate(now)) return clock.format(then)
  return `${then.getDate()}/${stripDot(localMonth.format(then))}`
}

export function formatDuration(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds))
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

export function funnelHeights(counts: readonly number[], max = 22, min = 4): number[] {
  const top = Math.max(0, ...counts)
  if (top === 0) return counts.map(() => min)
  return counts.map((count) => Math.max(min, Math.round((max * Math.log1p(count)) / Math.log1p(top))))
}

export function stageInSentence(name: string): string {
  return name.replace(
    /^(\p{Lu})(\p{Ll}+)(?=\s|$)/u,
    (_, first: string, rest: string) => `${first.toLocaleLowerCase('pt-BR')}${rest}`,
  )
}

const clockHour = new Intl.DateTimeFormat('pt-BR', { hour: 'numeric', minute: '2-digit' })

export function formatWhen(at: string, now: Date): string {
  const then = new Date(at)
  const days = daysBetween(localDate(then), localDate(now))
  const hour = clockHour.format(then).replace(':00', 'h').replace(':', 'h')
  if (days === 0) return interpolate(formatWords.at, { day: formatWords.today, hour })
  if (days === 1) return interpolate(formatWords.at, { day: formatWords.yesterday, hour })
  return interpolate(formatWords.on, { day: formatDay(at) })
}
