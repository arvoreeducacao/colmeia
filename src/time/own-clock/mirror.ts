import { localDate, type Punch, summarizePeriod, type WorkSchedule } from '../clock.js'
import type { ClockSettings, PersonRule, PunchChannel } from './types.js'

export type DayOffReason = 'rest' | 'holiday' | 'leave' | 'vacation' | 'day_off' | 'excused' | 'before_start'

export type DayFlag = 'absent' | 'incomplete' | 'short_break' | 'overtime' | 'short'

export type MirrorPunch = {
  id: string
  time: string
  kind: 'in' | 'out'
  recordNumber: number | null
  channel: PunchChannel | null
}

export type MirrorDay = {
  date: string
  punches: MirrorPunch[]
  workedMinutes: number
  expectedMinutes: number
  balanceMinutes: number
  breakMinutes: number | null
  dayOff: DayOffReason | null
  flags: DayFlag[]
  today: boolean
  future: boolean
}

export type MirrorTotals = {
  expectedMinutes: number
  workedMinutes: number
  overtimeMinutes: number
  shortMinutes: number
  absenceMinutes: number
  absences: number
  incompleteDays: number
  shortBreakDays: number
}

export type MirrorInput = {
  punches: readonly Punch[]
  from: string
  to: string
  now: Date
  timeZone: string
  schedule: WorkSchedule
  toleranceMinutes: number
  minimumBreakMinutes: number
  daysOff: ReadonlyMap<string, DayOffReason>
  startsOn: string | null
  balance?: boolean
}

const longDayMinutes = 360

const normalize = (value: string) =>
  value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .trim()
    .toLowerCase()

export function clockEnabled(settings: Pick<ClockSettings, 'startsOn'>, today: string): boolean {
  return settings.startsOn !== null && today >= settings.startsOn
}

export function punchesFor(
  settings: Pick<ClockSettings, 'contractTypes' | 'withoutContract'>,
  rule: Pick<PersonRule, 'punches'> | undefined,
  contractType: string | null | undefined,
): boolean {
  if (rule && rule.punches !== null) return rule.punches
  if (contractType?.trim()) {
    const type = normalize(contractType)
    return settings.contractTypes.some((item) => normalize(item) === type)
  }
  return settings.withoutContract
}

export function scheduleFor(
  settings: Pick<ClockSettings, 'weekdayMinutes'>,
  rule: Pick<PersonRule, 'weekdayMinutes'> | undefined,
): WorkSchedule {
  return { weekdayMinutes: rule?.weekdayMinutes ?? settings.weekdayMinutes }
}

const minutesBetween = (start: string, end: string) =>
  Math.max(0, Math.floor((Date.parse(end) - Date.parse(start)) / 60_000))

function breakOf(ats: readonly string[], workedMinutes: number): number | null {
  if (ats.length >= 4) {
    let total = 0
    for (let i = 1; i + 1 < ats.length; i += 2) total += minutesBetween(ats[i] ?? '', ats[i + 1] ?? '')
    return total
  }
  if (ats.length === 2 && workedMinutes > longDayMinutes) return 0
  return null
}

export function buildMirror(input: MirrorInput): { days: MirrorDay[]; totals: MirrorTotals } {
  const today = localDate(input.now, input.timeZone)
  const byAt = new Map(input.punches.map((punch) => [punch.at, punch]))
  const summary = summarizePeriod({
    punches: input.punches,
    from: input.from,
    to: input.to,
    now: input.now,
    timeZone: input.timeZone,
    schedule: input.schedule,
    daysOff: new Set(input.daysOff.keys()),
  })
  const days = summary.days.map((day): MirrorDay => {
    const punches = day.punches.map((punch): MirrorPunch => {
      const source = byAt.get(punch.at)
      return {
        id: source?.id ?? punch.at,
        time: punch.time,
        kind: punch.kind,
        recordNumber: source?.recordNumber ?? null,
        channel: source?.channel ?? null,
      }
    })
    const isToday = day.date === today
    const future = day.date > today
    const beforeStart = input.startsOn !== null && day.date < input.startsOn
    const scheduled = input.schedule.weekdayMinutes[new Date(`${day.date}T12:00:00Z`).getUTCDay()] ?? 0
    const balance = input.balance !== false
    const dayOff: DayOffReason | null = beforeStart
      ? 'before_start'
      : (input.daysOff.get(day.date) ?? (balance && scheduled === 0 ? 'rest' : null))
    const expectedMinutes = beforeStart || !balance ? 0 : day.expectedMinutes
    const closed = day.date < today && !day.incomplete
    const raw = day.workedMinutes - expectedMinutes
    const balanceMinutes =
      !balance || beforeStart || !closed || Math.abs(raw) <= input.toleranceMinutes ? 0 : raw
    const breakMinutes = breakOf(
      day.punches.map((punch) => punch.at),
      day.workedMinutes,
    )
    const flags: DayFlag[] = []
    if (!balance) {
      if (day.incomplete) flags.push('incomplete')
    } else if (!beforeStart) {
      const absent = expectedMinutes > 0 && day.punches.length === 0 && day.date < today
      if (absent) flags.push('absent')
      if (day.incomplete) flags.push('incomplete')
      if (
        closed &&
        day.workedMinutes > longDayMinutes &&
        breakMinutes !== null &&
        breakMinutes < input.minimumBreakMinutes
      ) {
        flags.push('short_break')
      }
      if (balanceMinutes > 0) flags.push('overtime')
      if (balanceMinutes < 0 && !absent) flags.push('short')
    }
    return {
      date: day.date,
      punches,
      workedMinutes: day.workedMinutes,
      expectedMinutes,
      balanceMinutes,
      breakMinutes,
      dayOff,
      flags,
      today: isToday,
      future,
    }
  })
  const totals: MirrorTotals = {
    expectedMinutes: 0,
    workedMinutes: 0,
    overtimeMinutes: 0,
    shortMinutes: 0,
    absenceMinutes: 0,
    absences: 0,
    incompleteDays: 0,
    shortBreakDays: 0,
  }
  for (const day of days) {
    if (!day.future) totals.expectedMinutes += day.expectedMinutes
    totals.workedMinutes += day.workedMinutes
    if (day.flags.includes('overtime')) totals.overtimeMinutes += day.balanceMinutes
    if (day.flags.includes('short')) totals.shortMinutes -= day.balanceMinutes
    if (day.flags.includes('absent')) {
      totals.absences += 1
      totals.absenceMinutes += day.expectedMinutes
    }
    if (day.flags.includes('incomplete')) totals.incompleteDays += 1
    if (day.flags.includes('short_break')) totals.shortBreakDays += 1
  }
  return { days, totals }
}
