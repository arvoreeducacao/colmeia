import { interpolate, plural } from '../../i18n/format.js'
import type { Session } from '../../session/session.js'
import type { Status } from '../../ui/status-dot.js'
import type { ClockStatus, DayFlag, Me, MirrorDay, PendingKind } from './clock-api.js'
import { clockText } from './clock-messages.js'
import { formatDurationLong } from './format.js'

export const seesCompanyClock = (session: Session) =>
  session.roles.some((role) => role === 'people_team' || role === 'payroll')

const t = clockText

export type PunchAction = keyof typeof t.me.actions

export function punchActions(
  status: ClockStatus,
  count: number,
): { primary: PunchAction | null; secondary: PunchAction | null } {
  if (status === 'not_started') return { primary: 'start', secondary: null }
  if (status === 'working')
    return count === 1 ? { primary: 'break', secondary: 'end' } : { primary: 'end', secondary: null }
  if (status === 'on_break') return { primary: 'back', secondary: null }
  return { primary: null, secondary: 'again' }
}

export type PunchLabel = keyof typeof t.me.labels

export function punchLabel(index: number, count: number, status: ClockStatus): PunchLabel {
  if (index === 0) return 'in'
  if (index % 2 === 0) return 'back'
  const hasNext = index < count - 1
  if (index === 1 && (hasNext || status === 'on_break')) return 'break'
  return 'out'
}

export function leadLine(status: ClockStatus, times: readonly string[]): string {
  const time = status === 'working' ? times[0] : times.at(-1)
  return interpolate(t.me.lead[status], { time: time ?? '' })
}

function direction(minutes: number): string {
  return interpolate(minutes > 0 ? t.me.above : t.me.below, { value: formatDurationLong(minutes) })
}

export function balanceSentence(
  me: Pick<Me, 'weekBalanceMinutes' | 'monthBalanceMinutes' | 'monthAbsences' | 'monthIncomplete'>,
): string {
  const week =
    me.weekBalanceMinutes === 0
      ? t.me.weekEven
      : interpolate(t.me.week, { value: direction(me.weekBalanceMinutes) })
  const month =
    me.monthBalanceMinutes === 0
      ? t.me.monthEven
      : interpolate(t.me.month, { value: direction(me.monthBalanceMinutes) })
  const issues = [
    plural(me.monthAbsences, t.me.absences),
    plural(me.monthIncomplete, t.me.incomplete),
  ].filter(Boolean)
  const tail = issues.length > 0 ? interpolate(t.me.monthIssues, { items: issues.join(' e ') }) : ''
  return `${week} ${month}${tail}.`
}

export function externalMonthSentence(me: Pick<Me, 'monthIncomplete'>): string {
  return me.monthIncomplete > 0
    ? interpolate(t.me.monthIncompleteOnly, { items: plural(me.monthIncomplete, t.me.incomplete) })
    : t.me.monthAllPunched
}

export type DayStatus = { status: Status; text: string }

const flagStatus: Record<DayFlag, Status> = {
  absent: 'risk',
  incomplete: 'warn',
  short_break: 'warn',
  short: 'warn',
  overtime: 'idle',
}

export function dayStatus(day: MirrorDay, pendingDates: ReadonlySet<string>): DayStatus | null {
  if (pendingDates.has(day.date)) return { status: 'person', text: t.mirror.pendingOnDay }
  const flag = (['absent', 'incomplete', 'short_break', 'short', 'overtime'] as const).find((item) =>
    day.flags.includes(item),
  )
  if (flag === 'short_break') {
    const text =
      day.breakMinutes === null
        ? t.mirror.flags.short_break_plain
        : interpolate(t.mirror.flags.short_break, { minutes: day.breakMinutes })
    return { status: flagStatus[flag], text }
  }
  if (flag) return { status: flagStatus[flag], text: t.mirror.flags[flag] }
  if (day.today) return { status: 'ok', text: t.mirror.today }
  if (day.dayOff && day.dayOff !== 'rest') return { status: 'idle', text: t.mirror.dayOff[day.dayOff] }
  return null
}

export function canAskOn(day: MirrorDay, pendingDates: ReadonlySet<string>): boolean {
  if (day.future || pendingDates.has(day.date)) return false
  return day.flags.some((flag) => flag === 'absent' || flag === 'incomplete' || flag === 'short')
}

export const pendingStatus: Record<PendingKind, Status> = {
  adjustment_pending: 'person',
  absence: 'risk',
  incomplete: 'warn',
  short_break: 'warn',
  time_off: 'idle',
}
