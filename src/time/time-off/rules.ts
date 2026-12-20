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
  accrualPeriodId?: string | null
  soldDays?: number | null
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

export function addMonths(date: string, months: number): string {
  const [year, month, day] = date.split('-').map(Number) as [number, number, number]
  const index = year * 12 + month - 1 + months
  const targetYear = Math.floor(index / 12)
  const targetMonth = (index % 12) + 1
  const lastDay = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate()
  return `${targetYear}-${String(targetMonth).padStart(2, '0')}-${String(Math.min(day, lastDay)).padStart(2, '0')}`
}

export type VacationPeriod = {
  id?: string
  acquiredFrom: string
  acquiredTo: string
  deadline: string | null
  preferredBy: string | null
  inProgress: boolean
  estimated: boolean
  entitledDays: number
  takenDays: number
  remainingDays: number
}

export type AccrualPeriod = {
  id: string
  personId: string
  startDate: string
  endDate: string
  entitledDays: number
  payrollTakenDays: number
  concessionDeadline: string | null
  baseDate: string | null
  origin: 'payroll' | 'calculated'
}

export type TakenVacation = DateRange & { accrualPeriodId?: string | null; soldDays?: number | null }

export const daysPerPeriod = 30

export const preferredMonths = 10

const preferredDate = (acquiredTo: string) => addMonths(acquiredTo, preferredMonths)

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
      preferredBy: preferredDate(acquiredTo),
      inProgress: false,
      estimated: true,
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

export function payrollVacationPeriods(
  accruals: readonly AccrualPeriod[],
  today: string,
  taken: readonly TakenVacation[],
): VacationPeriod[] {
  const sorted = accruals
    .filter((accrual) => accrual.startDate <= today)
    .toSorted((a, b) => a.startDate.localeCompare(b.startDate))
  const periods = sorted.map((accrual) => ({
    id: accrual.id,
    acquiredFrom: accrual.startDate,
    acquiredTo: accrual.endDate,
    deadline: accrual.concessionDeadline ?? addDays(addYears(accrual.startDate, 2), -1),
    preferredBy: preferredDate(accrual.endDate),
    inProgress: accrual.endDate >= today,
    estimated: accrual.origin !== 'payroll',
    entitledDays: accrual.entitledDays,
    takenDays: Math.min(accrual.payrollTakenDays, accrual.entitledDays),
    remainingDays: Math.max(accrual.entitledDays - accrual.payrollTakenDays, 0),
  }))
  const baseDates = new Map(sorted.map((accrual) => [accrual.id, accrual.baseDate]))
  const latestBase = sorted.reduce<string | null>(
    (latest, accrual) =>
      accrual.baseDate && (!latest || accrual.baseDate > latest) ? accrual.baseDate : latest,
    null,
  )
  for (const range of taken.toSorted((a, b) => a.startDate.localeCompare(b.startDate))) {
    const linked = periods.find((period) => period.id === range.accrualPeriodId)
    const base = linked ? baseDates.get(linked.id) : latestBase
    if (base && range.startDate <= base) continue
    let days = calendarDays(range) + (range.soldDays ?? 0)
    const order = linked ? [linked, ...periods.filter((period) => period !== linked)] : periods
    for (const period of order) {
      if (days === 0) break
      if (period.acquiredFrom > range.startDate || period.remainingDays === 0) continue
      const used = Math.min(days, period.remainingDays)
      period.takenDays += used
      period.remainingDays -= used
      days -= used
    }
  }
  return periods
}

const contractorWords = ['pj', 'contractor', 'autonomo', 'freelancer']
const contractorPhrases = ['pessoa juridica', 'prestador de servico', 'prestacao de servico']
const employeeWords = ['clt', 'empregado', 'employee']

export function isContractor(contractType: string | null | undefined): boolean {
  if (!contractType) return false
  const key = contractType
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
  const words = key.split(' ')
  if (employeeWords.some((word) => words.includes(word))) return false
  return (
    contractorWords.some((word) => words.includes(word)) ||
    contractorPhrases.some((phrase) => key.includes(phrase))
  )
}

export function withoutLaborDeadlines(periods: readonly VacationPeriod[]): VacationPeriod[] {
  return periods.map((period) => ({ ...period, deadline: null, preferredBy: null }))
}

export function periodToTake(
  periods: readonly VacationPeriod[],
  startDate: string,
): VacationPeriod | undefined {
  return periods.find((period) => period.remainingDays > 0 && period.acquiredFrom <= startDate)
}

export function availableDays(periods: readonly VacationPeriod[], startDate: string): number {
  return periods
    .filter((period) => period.acquiredFrom <= startDate)
    .reduce((sum, period) => sum + period.remainingDays, 0)
}
