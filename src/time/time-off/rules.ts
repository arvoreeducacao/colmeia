import { addDays, eachDate, weekday } from '../clock.js'

export type TimeOffKind = 'vacation' | 'day_off'
export type TimeOffStatus = 'pending' | 'approved' | 'declined' | 'cancelled'

export type TimeOff = {
  id: string
  personId: string
  kind: TimeOffKind
  status: TimeOffStatus
  startDate: string
  endDate: string
  requestedStartDate: string
  requestedEndDate: string
  requestedBy: string
  requestedAt: string
  decidedBy: string | null
  decidedAt: string | null
  sellDays?: boolean | null
  thirteenthAdvance?: boolean | null
}

export type VacationAnswers = { sellDays: boolean; thirteenthAdvance: boolean }

export type DateRange = { startDate: string; endDate: string }

export type CltIssue = 'too_short' | 'starts_on_rest' | 'starts_before_rest'

export type CoverageCheck = {
  minimum: number | null
  lowestPresent: number | null
  shortDays: { date: string; present: number }[]
}

export const minimumVacationDays = 5

export const calendarDays = (range: DateRange) => eachDate(range.startDate, range.endDate).length

export const isRestDay = (date: string, holidays: ReadonlySet<string>) =>
  weekday(date) === 0 || weekday(date) === 6 || holidays.has(date)

export function cltIssues(kind: TimeOffKind, range: DateRange, holidays: ReadonlySet<string>): CltIssue[] {
  if (kind !== 'vacation') return []
  const issues: CltIssue[] = []
  if (calendarDays(range) < minimumVacationDays) issues.push('too_short')
  if (isRestDay(range.startDate, holidays)) issues.push('starts_on_rest')
  else if ([1, 2].some((offset) => isRestDay(addDays(range.startDate, offset), holidays))) {
    issues.push('starts_before_rest')
  }
  return issues
}

export const overlaps = (a: DateRange, b: DateRange) => a.startDate <= b.endDate && b.startDate <= a.endDate

export function presentByDate(
  members: readonly string[],
  away: ReadonlyMap<string, ReadonlySet<string>>,
  dates: readonly string[],
  holidays: ReadonlySet<string>,
): Map<string, number | null> {
  const result = new Map<string, number | null>()
  for (const date of dates) {
    if (isRestDay(date, holidays)) {
      result.set(date, null)
      continue
    }
    result.set(date, members.filter((personId) => !away.get(personId)?.has(date)).length)
  }
  return result
}

export function checkCoverage(
  personId: string,
  range: DateRange,
  members: readonly string[],
  away: ReadonlyMap<string, ReadonlySet<string>>,
  minimum: number | null,
  holidays: ReadonlySet<string>,
): CoverageCheck {
  const dates = eachDate(range.startDate, range.endDate)
  const withRequest = new Map(away)
  withRequest.set(personId, new Set([...(away.get(personId) ?? []), ...dates]))
  const present = presentByDate(members, withRequest, dates, holidays)
  const counts = [...present.values()].filter((value): value is number => value !== null)
  const shortDays =
    minimum === null
      ? []
      : [...present].flatMap(([date, value]) =>
          value !== null && value < minimum ? [{ date, present: value }] : [],
        )
  return { minimum, lowestPresent: counts.length ? Math.min(...counts) : null, shortDays }
}

export function suggestShift(
  kind: TimeOffKind,
  personId: string,
  range: DateRange,
  members: readonly string[],
  away: ReadonlyMap<string, ReadonlySet<string>>,
  minimum: number | null,
  holidays: ReadonlySet<string>,
  earliest: string,
  searchDays = 45,
): DateRange | null {
  if (minimum === null) return null
  const length = calendarDays(range)
  for (let shift = 1; shift <= searchDays; shift++) {
    for (const direction of [1, -1]) {
      const startDate = addDays(range.startDate, shift * direction)
      if (startDate < earliest) continue
      const candidate = { startDate, endDate: addDays(startDate, length - 1) }
      if (cltIssues(kind, candidate, holidays).length) continue
      if (checkCoverage(personId, candidate, members, away, minimum, holidays).shortDays.length === 0) {
        return candidate
      }
    }
  }
  return null
}

export function addYears(date: string, years: number): string {
  const [year, month, day] = date.split('-').map(Number) as [number, number, number]
  const target = year + years
  const lastDay = new Date(Date.UTC(target, month, 0)).getUTCDate()
  return `${target}-${String(month).padStart(2, '0')}-${String(Math.min(day, lastDay)).padStart(2, '0')}`
}

export type VacationPeriod = {
  acquiredFrom: string
  acquiredTo: string
  deadline: string
  entitledDays: number
  takenDays: number
  remainingDays: number
}

export const daysPerPeriod = 30

export function vacationPeriods(
  startDate: string,
  today: string,
  taken: readonly DateRange[],
): VacationPeriod[] {
  const periods: VacationPeriod[] = []
  for (let i = 0; ; i++) {
    const acquiredTo = addDays(addYears(startDate, i + 1), -1)
    if (acquiredTo >= today) break
    periods.push({
      acquiredFrom: addYears(startDate, i),
      acquiredTo,
      deadline: addDays(addYears(startDate, i + 2), -1),
      entitledDays: daysPerPeriod,
      takenDays: 0,
      remainingDays: daysPerPeriod,
    })
  }
  for (const range of taken.toSorted((a, b) => a.startDate.localeCompare(b.startDate))) {
    let days = calendarDays(range)
    for (const period of periods) {
      if (days === 0) break
      if (period.acquiredTo >= range.startDate || period.remainingDays === 0) continue
      const used = Math.min(days, period.remainingDays)
      period.takenDays += used
      period.remainingDays -= used
      days -= used
    }
  }
  return periods
}
