export type Punch = {
  id: string
  personId: string
  at: string
  source: string
  externalId: string
  recordNumber?: number | null
  channel?: 'web' | 'slack' | 'adjustment' | null
}

export type WorkSchedule = { weekdayMinutes: readonly number[] }

export const standardSchedule: WorkSchedule = { weekdayMinutes: [0, 480, 480, 480, 480, 480, 0] }

export type ClockStatus = 'not_started' | 'working' | 'on_break' | 'done'

export type DayPunch = { at: string; time: string; kind: 'in' | 'out' }

export type WorkDay = {
  date: string
  punches: DayPunch[]
  workedMinutes: number
  expectedMinutes: number
  balanceMinutes: number
  openSince: string | null
  incomplete: boolean
}

export type PeriodInput = {
  punches: readonly Punch[]
  from: string
  to: string
  now: Date
  timeZone: string
  schedule?: WorkSchedule
  daysOff?: ReadonlySet<string>
}

const dateFormatters = new Map<string, Intl.DateTimeFormat>()
const timeFormatters = new Map<string, Intl.DateTimeFormat>()

function formatter(
  cache: Map<string, Intl.DateTimeFormat>,
  timeZone: string,
  options: Intl.DateTimeFormatOptions,
) {
  let current = cache.get(timeZone)
  if (!current) {
    current = new Intl.DateTimeFormat('en-CA', { timeZone, ...options })
    cache.set(timeZone, current)
  }
  return current
}

export function localDate(at: string | Date, timeZone: string): string {
  return formatter(dateFormatters, timeZone, { year: 'numeric', month: '2-digit', day: '2-digit' }).format(
    new Date(at),
  )
}

export function localTime(at: string | Date, timeZone: string): string {
  const parts = formatter(timeFormatters, timeZone, {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(at))
  const hour = parts.find((part) => part.type === 'hour')?.value ?? '00'
  const minute = parts.find((part) => part.type === 'minute')?.value ?? '00'
  return `${hour}:${minute}`
}

export function weekday(date: string): number {
  return new Date(`${date}T12:00:00Z`).getUTCDay()
}

export function addDays(date: string, days: number): string {
  const next = new Date(`${date}T12:00:00Z`)
  next.setUTCDate(next.getUTCDate() + days)
  return next.toISOString().slice(0, 10)
}

export function eachDate(from: string, to: string): string[] {
  const dates: string[] = []
  for (let current = from; current <= to; current = addDays(current, 1)) dates.push(current)
  return dates
}

export function weekOf(date: string): { from: string; to: string } {
  const offset = (weekday(date) + 6) % 7
  const from = addDays(date, -offset)
  return { from, to: addDays(from, 6) }
}

export function monthOf(date: string): { from: string; to: string } {
  const from = `${date.slice(0, 7)}-01`
  const next = new Date(`${from}T12:00:00Z`)
  next.setUTCMonth(next.getUTCMonth() + 1)
  return { from, to: addDays(next.toISOString().slice(0, 10), -1) }
}

const minutesBetween = (start: string | Date, end: string | Date) =>
  Math.max(0, Math.floor((new Date(end).getTime() - new Date(start).getTime()) / 60_000))

export function clockStatus(day: Pick<WorkDay, 'punches'>): ClockStatus {
  const count = day.punches.length
  if (count === 0) return 'not_started'
  if (count % 2 === 1) return 'working'
  return count < 4 ? 'on_break' : 'done'
}

export function summarizePeriod(input: PeriodInput): { days: WorkDay[]; balanceMinutes: number } {
  const schedule = input.schedule ?? standardSchedule
  const today = localDate(input.now, input.timeZone)
  const byDate = new Map<string, Punch[]>()
  for (const punch of input.punches) {
    const date = localDate(punch.at, input.timeZone)
    if (date < input.from || date > input.to) continue
    byDate.set(date, [...(byDate.get(date) ?? []), punch])
  }
  const days = eachDate(input.from, input.to).map((date): WorkDay => {
    const sorted = (byDate.get(date) ?? []).toSorted((a, b) => a.at.localeCompare(b.at))
    const punches = sorted.map(
      (punch, index): DayPunch => ({
        at: punch.at,
        time: localTime(punch.at, input.timeZone),
        kind: index % 2 === 0 ? 'in' : 'out',
      }),
    )
    let workedMinutes = 0
    for (let i = 0; i + 1 < sorted.length; i += 2) {
      workedMinutes += minutesBetween(sorted[i]?.at ?? '', sorted[i + 1]?.at ?? '')
    }
    const open = sorted.length % 2 === 1 ? (sorted.at(-1)?.at ?? null) : null
    if (open && date === today) workedMinutes += minutesBetween(open, input.now)
    const incomplete = open !== null && date < today
    const expectedMinutes = input.daysOff?.has(date) ? 0 : (schedule.weekdayMinutes[weekday(date)] ?? 0)
    const closed = date < today && !incomplete
    return {
      date,
      punches,
      workedMinutes,
      expectedMinutes,
      balanceMinutes: closed ? workedMinutes - expectedMinutes : 0,
      openSince: date === today ? open : null,
      incomplete,
    }
  })
  return { days, balanceMinutes: days.reduce((sum, day) => sum + day.balanceMinutes, 0) }
}
