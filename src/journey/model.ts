import { addDays } from '../flows/model.js'
import { type JourneyPhase, LAST_DAY } from './contract.js'

const weekday = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay()

export function firstDaysEnd(startDate: string): string {
  const end = addDays(startDate, 6)
  const day = weekday(end)
  if (day === 0) return addDays(end, -2)
  return day === 6 ? addDays(end, -1) : end
}

export const ninetyDaysEnd = (startDate: string): string => addDays(startDate, LAST_DAY - 1)

export function dayNumber(startDate: string, today: string): number {
  return (
    Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${startDate}T00:00:00Z`)) / 86_400_000) + 1
  )
}

export function phaseOn(startDate: string | null, today: string): JourneyPhase | null {
  if (!startDate || today < startDate) return 'before'
  if (today <= firstDaysEnd(startDate)) return 'first_days'
  return today <= ninetyDaysEnd(startDate) ? 'ninety_days' : null
}

export function phaseOfRequest(
  request: { status: string; anchorDate: string | null; closedAt: string | null },
  today: string,
): JourneyPhase | null {
  if (request.status === 'cancelled') return null
  const phase = phaseOn(request.anchorDate, today)
  if (request.closedAt === null) return phase ?? 'ninety_days'
  return phase === 'before' && !request.anchorDate ? null : phase
}

export const phaseOfDay = (day: number): JourneyPhase =>
  day < 0 ? 'before' : day < 7 ? 'first_days' : 'ninety_days'
