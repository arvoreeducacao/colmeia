import { isLeaderOf, type ReportingLines } from '../../core/org.js'
import { canRead } from '../../core/policy.js'
import type { Person, Role, Viewer } from '../../core/types.js'
import type { Reader } from '../../security/audit.js'
import {
  addDays,
  clockStatus,
  eachDate,
  localDate,
  localTime,
  monthOf,
  type Punch,
  weekday,
  weekOf,
} from '../clock.js'
import { holidaysBetween } from '../holidays.js'
import type { PeopleDirectory } from '../ports.js'
import type { TimeClockRepository } from '../repository.js'
import type { TimeOffRepository } from '../time-off/repository.js'
import {
  buildMirror,
  clockEnabled,
  type DayOffReason,
  type MirrorDay,
  punchesFor,
  scheduleFor,
} from './mirror.js'
import type { OwnClockRepository, PersonContract } from './repository.js'
import type {
  Adjustment,
  AdjustmentKind,
  ClockSettings,
  ClockSettingsInput,
  Employer,
  MonthClosing,
  PersonRule,
  PersonRuleInput,
  PunchChannel,
} from './types.js'

export type OwnClockErrorCode =
  | 'forbidden'
  | 'not_found'
  | 'clock_off'
  | 'not_required'
  | 'month_closed'
  | 'status_changed'
  | 'too_soon'
  | 'invalid'
  | 'not_pending'
  | 'already_closed'
  | 'not_closed'
  | 'external_clock'

export class OwnClockError extends Error {
  constructor(readonly code: OwnClockErrorCode) {
    super(code)
    this.name = 'OwnClockError'
  }
}

export type OwnClockDeps = {
  repository: OwnClockRepository
  punches: Pick<TimeClockRepository, 'listPunches' | 'listLeaves'>
  timeOff: Pick<TimeOffRepository, 'listApprovedBetween' | 'listHolidays'>
  people: PeopleDirectory
  receiptCode: (value: string) => string
  timeZone: string
  extraDaysOff: readonly string[]
  source?: ClockSource
  punchUrl?: string | null
  external?: ExternalClock
  now?: () => Date
  newId?: () => string
}

export type ClockSource = 'colmeia' | 'external'

export type ExternalConnection = {
  configured: boolean
  lastReadAt: string | null
  error: string | null
}

export type ExternalClock = {
  status(): Promise<ExternalConnection>
  activePeople(): ReadonlySet<string> | null
}

export type Receipt = {
  recordNumber: number
  date: string
  time: string
  channel: PunchChannel
  code: string
}

export type PendingKind = 'adjustment_pending' | 'absence' | 'incomplete' | 'short_break' | 'time_off'

export type CompanyRow = {
  personId: string
  name: string
  teamId: string | null
  expectedMinutes: number
  workedMinutes: number
  overtimeMinutes: number
  shortMinutes: number
  absences: number
  incompleteDays: number
  shortBreakDays: number
  pendingAdjustments: number
  pending: { kind: PendingKind; date: string | null } | null
}

export type AdjustmentRequest = { date: string; kind: AdjustmentKind; time: string | null; reason: string }

const backOffice: readonly Role[] = ['people_team', 'payroll']
const minimumGapMs = 60_000
const monthPattern = /^\d{4}-(0[1-9]|1[0-2])$/
const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/

const hasRole = (viewer: Viewer, roles: readonly Role[]) => viewer.roles.some((role) => roles.includes(role))
const later = (a: string, b: string) => [a, b].sort()[1] ?? a
const earlier = (a: string, b: string) => [a, b].sort()[0] ?? a
const displayName = (person: Person) => person.preferredName ?? person.name

export function zonedInstant(date: string, time: string, timeZone: string): string {
  const [year = 0, month = 1, day = 1] = date.split('-').map(Number)
  const [hour = 0, minute = 0] = time.split(':').map(Number)
  const guess = Date.UTC(year, month - 1, day, hour, minute)
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(new Date(guess))
  const part = (type: string) => Number(parts.find((item) => item.type === type)?.value ?? 0)
  const seen = Date.UTC(part('year'), part('month') - 1, part('day'), part('hour'), part('minute'))
  return new Date(guess - (seen - guess)).toISOString()
}

export function formatReceiptCode(digest: string): string {
  const hex = Buffer.from(digest, 'base64url').toString('hex').slice(0, 16).toUpperCase()
  return hex.match(/.{4}/g)?.join(' ') ?? hex
}

function csvField(value: string): string {
  const safe = /^[=+\-@]/.test(value) ? `'${value}` : value
  return /[",\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe
}

const hours = (minutes: number) =>
  `${Math.floor(minutes / 60)}:${String(Math.abs(minutes) % 60).padStart(2, '0')}`

type Context = {
  settings: ClockSettings
  rules: Map<string, PersonRule>
  contracts: Map<string, PersonContract>
}

export class OwnClockService {
  private readonly now: () => Date
  private readonly newId: () => string

  constructor(private readonly deps: OwnClockDeps) {
    this.now = deps.now ?? (() => new Date())
    this.newId = deps.newId ?? (() => crypto.randomUUID())
  }

  get source(): ClockSource {
    return this.deps.source ?? 'colmeia'
  }

  private assertOwn() {
    if (this.source !== 'colmeia') throw new OwnClockError('external_clock')
  }

  private sourceView() {
    return {
      source: this.source,
      punchUrl: this.deps.punchUrl ?? null,
      balance: this.source === 'colmeia',
      sourceRead: this.source === 'colmeia' || (this.deps.external?.activePeople() ?? null) !== null,
    }
  }

  private async externalEnabled(): Promise<boolean> {
    return (await this.deps.external?.status())?.configured ?? false
  }

  private async enabledNow(ctx: Context, today: string): Promise<boolean> {
    return this.source === 'colmeia' ? clockEnabled(ctx.settings, today) : this.externalEnabled()
  }

  private async externalPunches(reader: Reader, personId: string, month: { from: string; to: string }) {
    const punches = await this.deps.punches.listPunches(
      reader,
      personId,
      `${month.from}T00:00:00.000Z`,
      `${addDays(month.to, 1)}T23:59:59.999Z`,
    )
    return punches.length > 0
  }

  private async requiredNow(ctx: Context, reader: Reader, personId: string, today: string) {
    if (this.source === 'colmeia') return this.punchesPerson(ctx, personId)
    const active = this.deps.external?.activePeople()
    if (active?.has(personId)) return true
    return this.externalPunches(reader, personId, monthOf(today))
  }

  private today(at = this.now()) {
    return localDate(at, this.deps.timeZone)
  }

  private async context(): Promise<Context> {
    const [settings, rules, contracts] = await Promise.all([
      this.deps.repository.getSettings(),
      this.deps.repository.listRules(),
      this.deps.repository.listContracts(),
    ])
    return {
      settings,
      rules: new Map(rules.map((rule) => [rule.personId, rule])),
      contracts: new Map(contracts.map((contract) => [contract.personId, contract])),
    }
  }

  private punchesPerson(ctx: Context, personId: string) {
    return punchesFor(ctx.settings, ctx.rules.get(personId), ctx.contracts.get(personId)?.contractType)
  }

  private employerOf(ctx: Context, personId: string): Employer | null {
    const { employers } = ctx.settings
    const name = ctx.contracts.get(personId)?.employer?.trim().toLowerCase()
    const match = name ? employers.find((employer) => employer.name.trim().toLowerCase() === name) : undefined
    return match ?? (employers.length === 1 ? (employers[0] ?? null) : null)
  }

  private receipt(punch: Punch): Receipt | null {
    if (punch.recordNumber === null || punch.recordNumber === undefined || !punch.channel) return null
    const at = new Date(punch.at)
    return {
      recordNumber: punch.recordNumber,
      date: localDate(at, this.deps.timeZone),
      time: localTime(at, this.deps.timeZone),
      channel: punch.channel,
      code: formatReceiptCode(
        this.deps.receiptCode(`${punch.id}|${punch.personId}|${punch.at}|${punch.recordNumber}`),
      ),
    }
  }

  private async daysOff(personId: string, from: string, to: string): Promise<Map<string, DayOffReason>> {
    const today = this.today()
    const result = new Map<string, DayOffReason>()
    const holidays = holidaysBetween(from, to, this.deps.extraDaysOff)
    for (const date of await this.deps.timeOff.listHolidays()) {
      if (date >= from && date <= to) holidays.add(date)
    }
    for (const date of holidays) result.set(date, 'holiday')
    for (const leave of await this.deps.punches.listLeaves(personId)) {
      const end = leave.endDate ?? today
      for (const date of eachDate(later(leave.startDate, from), earlier(end, to))) {
        result.set(date, 'leave')
      }
    }
    for (const item of await this.deps.timeOff.listApprovedBetween(from, to)) {
      if (item.personId !== personId) continue
      const start = later(item.startDate, from)
      const end = earlier(item.endDate, to)
      for (const date of eachDate(start, end))
        result.set(date, item.kind === 'vacation' ? 'vacation' : 'day_off')
    }
    return result
  }

  private async mirrorOf(
    reader: Reader,
    ctx: Context,
    personId: string,
    from: string,
    to: string,
    adjustments: readonly Adjustment[],
  ) {
    const punches = await this.deps.punches.listPunches(
      reader,
      personId,
      `${addDays(from, -1)}T00:00:00.000Z`,
      `${addDays(to, 1)}T23:59:59.999Z`,
    )
    const daysOff = await this.daysOff(personId, from, to)
    for (const adjustment of adjustments) {
      if (adjustment.kind === 'excused_day' && adjustment.status === 'approved') {
        daysOff.set(adjustment.date, 'excused')
      }
    }
    const rule = ctx.rules.get(personId)
    return {
      punches,
      ...buildMirror({
        punches,
        from,
        to,
        now: this.now(),
        timeZone: this.deps.timeZone,
        schedule: scheduleFor(ctx.settings, rule),
        toleranceMinutes: ctx.settings.toleranceMinutes,
        minimumBreakMinutes: ctx.settings.minimumBreakMinutes,
        daysOff,
        startsOn: this.source === 'colmeia' ? ctx.settings.startsOn : null,
        balance: this.source === 'colmeia',
      }),
    }
  }

  private async assertOpen(month: string) {
    const closing = await this.deps.repository.getClosing(month)
    if (closing?.status === 'closed') throw new OwnClockError('month_closed')
  }

  async appliesTo(personId: string): Promise<boolean> {
    if (this.source === 'external' && !(await this.externalEnabled())) return false
    const ctx = await this.context()
    const today = this.today()
    if (!(await this.enabledNow(ctx, today))) return false
    return this.requiredNow(ctx, { personId, purpose: 'time_clock' }, personId, today)
  }

  async me(viewer: Viewer) {
    const ctx = await this.context()
    const today = this.today()
    const enabled = await this.enabledNow(ctx, today)
    const required = await this.requiredNow(
      ctx,
      { personId: viewer.personId, purpose: 'time_clock' },
      viewer.personId,
      today,
    )
    const base = {
      ...this.sourceView(),
      date: today,
      enabled,
      required,
      startsOn: ctx.settings.startsOn,
      overtime: ctx.settings.overtime,
      employer: this.employerOf(ctx, viewer.personId),
    }
    if (!enabled || !required) return { ...base, today: null }
    const week = weekOf(today)
    const month = monthOf(today)
    const from = earlier(week.from, month.from)
    const to = later(week.to, month.to)
    const reader: Reader = { personId: viewer.personId, purpose: 'time_clock' }
    const adjustments = await this.deps.repository.listAdjustments(reader, {
      personIds: [viewer.personId],
      from,
      to,
    })
    const { days, punches } = await this.mirrorOf(reader, ctx, viewer.personId, from, to, adjustments)
    const day = days.find((item) => item.date === today)
    const inRange = (start: string, end: string) =>
      days.filter((item) => item.date >= start && item.date <= end)
    const sum = (items: MirrorDay[]) => items.reduce((total, item) => total + item.balanceMinutes, 0)
    const monthDays = inRange(month.from, month.to)
    const byId = new Map(punches.map((punch) => [punch.id, punch]))
    return {
      ...base,
      today: {
        status: day ? clockStatus(day) : 'not_started',
        workedMinutes: day?.workedMinutes ?? 0,
        expectedMinutes: day?.expectedMinutes ?? 0,
        punches: (day?.punches ?? []).map((punch) => {
          const source = byId.get(punch.id)
          return { ...punch, receipt: source ? this.receipt(source) : null }
        }),
      },
      weekBalanceMinutes: sum(inRange(week.from, week.to)),
      monthBalanceMinutes: sum(monthDays),
      monthAbsences: monthDays.filter((item) => item.flags.includes('absent')).length,
      monthIncomplete: monthDays.filter((item) => item.flags.includes('incomplete')).length,
    }
  }

  async punch(personId: string, channel: Exclude<PunchChannel, 'adjustment'>, expected?: string) {
    this.assertOwn()
    const ctx = await this.context()
    const at = this.now()
    const today = this.today(at)
    if (!clockEnabled(ctx.settings, today)) throw new OwnClockError('clock_off')
    if (!this.punchesPerson(ctx, personId)) throw new OwnClockError('not_required')
    await this.assertOpen(today.slice(0, 7))
    const reader: Reader = { personId, purpose: 'time_clock' }
    const punches = await this.deps.punches.listPunches(
      reader,
      personId,
      `${addDays(today, -1)}T00:00:00.000Z`,
      `${addDays(today, 1)}T23:59:59.999Z`,
    )
    const todays = punches.filter((punch) => localDate(punch.at, this.deps.timeZone) === today)
    const status = clockStatus({ punches: todays.map((punch) => ({ at: punch.at, time: '', kind: 'in' })) })
    if (expected !== undefined && expected !== status) throw new OwnClockError('status_changed')
    const last = todays.at(-1)
    if (last && at.getTime() - Date.parse(last.at) < minimumGapMs) throw new OwnClockError('too_soon')
    const recorded = await this.deps.repository.recordPunch({
      id: this.newId(),
      personId,
      at: at.toISOString(),
      channel,
    })
    const kind = todays.length % 2 === 0 ? 'in' : 'out'
    const after = clockStatus({
      punches: [...todays, recorded].map((punch) => ({ at: punch.at, time: '', kind: 'in' })),
    })
    const workedMinutes = this.workedOf([...todays.map((punch) => punch.at), recorded.at], at)
    return {
      kind,
      status: after,
      workedMinutes,
      expectedMinutes: scheduleFor(ctx.settings, ctx.rules.get(personId)).weekdayMinutes[weekday(today)] ?? 0,
      employer: this.employerOf(ctx, personId),
      receipt: this.receipt({ ...recorded, source: 'colmeia', externalId: String(recorded.recordNumber) }),
    }
  }

  private workedOf(ats: readonly string[], now: Date): number {
    let total = 0
    for (let i = 0; i < ats.length; i += 2) {
      const start = Date.parse(ats[i] ?? '')
      const end = ats[i + 1] ? Date.parse(ats[i + 1] ?? '') : now.getTime()
      total += Math.max(0, Math.floor((end - start) / 60_000))
    }
    return total
  }

  private canReadMirror(viewer: Viewer, personId: string, lines: ReportingLines) {
    return canRead(viewer, personId, 'personal', lines)
  }

  canDecide(viewer: Viewer, personId: string, lines: ReportingLines): boolean {
    if (viewer.personId === personId) return false
    return hasRole(viewer, ['people_team']) || isLeaderOf(viewer.personId, personId, lines)
  }

  async month(viewer: Viewer, personId: string, month: string) {
    if (!monthPattern.test(month)) throw new OwnClockError('invalid')
    const lines = await this.deps.people.reportingLines()
    if (!lines.has(personId)) throw new OwnClockError('not_found')
    if (!this.canReadMirror(viewer, personId, lines)) throw new OwnClockError('forbidden')
    const person = (await this.deps.people.listPeople()).find((item) => item.id === personId)
    const ctx = await this.context()
    const range = monthOf(`${month}-01`)
    const reader: Reader = { personId: viewer.personId, purpose: 'time_clock' }
    const adjustments = await this.deps.repository.listAdjustments(reader, {
      personIds: [personId],
      from: range.from,
      to: range.to,
    })
    const { days, totals } = await this.mirrorOf(reader, ctx, personId, range.from, range.to, adjustments)
    const closing = (await this.deps.repository.getClosing(month)) ?? null
    const closed = closing?.status === 'closed'
    const today = this.today()
    const own = this.source === 'colmeia'
    return {
      ...this.sourceView(),
      personId,
      personName: person ? displayName(person) : '',
      month,
      required: await this.requiredNow(ctx, reader, personId, `${month}-01`),
      contractType: ctx.contracts.get(personId)?.contractType ?? null,
      days,
      totals,
      adjustments: adjustments.filter((item) => item.status !== 'cancelled'),
      closing,
      canRequest:
        own &&
        viewer.personId === personId &&
        !closed &&
        clockEnabled(ctx.settings, today) &&
        month <= today.slice(0, 7),
      canDecide: own && !closed && this.canDecide(viewer, personId, lines),
    }
  }

  async requestAdjustment(viewer: Viewer, input: AdjustmentRequest): Promise<Adjustment> {
    this.assertOwn()
    const ctx = await this.context()
    const today = this.today()
    const reason = input.reason.trim()
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date) || input.date > today) throw new OwnClockError('invalid')
    if (reason.length === 0 || reason.length > 500) throw new OwnClockError('invalid')
    if (input.kind === 'missing_punch' && (!input.time || !timePattern.test(input.time))) {
      throw new OwnClockError('invalid')
    }
    if (!clockEnabled(ctx.settings, today)) throw new OwnClockError('clock_off')
    if (ctx.settings.startsOn && input.date < ctx.settings.startsOn) throw new OwnClockError('invalid')
    if (!this.punchesPerson(ctx, viewer.personId)) throw new OwnClockError('not_required')
    if (input.kind === 'missing_punch' && input.time) {
      const at = zonedInstant(input.date, input.time, this.deps.timeZone)
      if (Date.parse(at) > this.now().getTime()) throw new OwnClockError('invalid')
    }
    await this.assertOpen(input.date.slice(0, 7))
    const adjustment: Adjustment = {
      id: this.newId(),
      personId: viewer.personId,
      date: input.date,
      kind: input.kind,
      time: input.kind === 'missing_punch' ? input.time : null,
      reason,
      status: 'pending',
      requestedAt: this.now().toISOString(),
      decidedBy: null,
      decidedAt: null,
      punchId: null,
    }
    await this.deps.repository.saveAdjustment(adjustment)
    return adjustment
  }

  async cancelAdjustment(viewer: Viewer, id: string): Promise<void> {
    const adjustment = await this.deps.repository.getAdjustment(
      { personId: viewer.personId, purpose: 'time_clock' },
      id,
    )
    if (!adjustment || adjustment.personId !== viewer.personId) throw new OwnClockError('not_found')
    if (adjustment.status !== 'pending') throw new OwnClockError('not_pending')
    await this.deps.repository.updateAdjustment({ ...adjustment, status: 'cancelled' })
  }

  async pendingAdjustments(viewer: Viewer) {
    if (this.source !== 'colmeia') return []
    const lines = await this.deps.people.reportingLines()
    const people = new Map((await this.deps.people.listPeople()).map((person) => [person.id, person]))
    const allowed = [...lines.keys()].filter((personId) => this.canDecide(viewer, personId, lines))
    if (allowed.length === 0) return []
    const reader: Reader = { personId: viewer.personId, purpose: 'time_clock_adjustment' }
    const pending = await this.deps.repository.listAdjustments(reader, {
      personIds: allowed,
      status: 'pending',
    })
    const closedMonths = new Set<string>()
    for (const month of new Set(pending.map((item) => item.date.slice(0, 7)))) {
      if ((await this.deps.repository.getClosing(month))?.status === 'closed') closedMonths.add(month)
    }
    const result = []
    for (const adjustment of pending) {
      if (closedMonths.has(adjustment.date.slice(0, 7))) continue
      const person = people.get(adjustment.personId)
      const punches = await this.deps.punches.listPunches(
        reader,
        adjustment.personId,
        `${addDays(adjustment.date, -1)}T00:00:00.000Z`,
        `${addDays(adjustment.date, 1)}T23:59:59.999Z`,
      )
      result.push({
        ...adjustment,
        personName: person ? displayName(person) : '',
        dayPunches: punches
          .filter((punch) => localDate(punch.at, this.deps.timeZone) === adjustment.date)
          .map((punch) => localTime(punch.at, this.deps.timeZone)),
      })
    }
    return result
  }

  async decide(viewer: Viewer, id: string, approve: boolean): Promise<Adjustment> {
    this.assertOwn()
    const reader: Reader = { personId: viewer.personId, purpose: 'time_clock_adjustment' }
    const adjustment = await this.deps.repository.getAdjustment(reader, id)
    if (!adjustment) throw new OwnClockError('not_found')
    const lines = await this.deps.people.reportingLines()
    if (!this.canDecide(viewer, adjustment.personId, lines)) throw new OwnClockError('forbidden')
    if (adjustment.status !== 'pending') throw new OwnClockError('not_pending')
    await this.assertOpen(adjustment.date.slice(0, 7))
    const decidedAt = this.now().toISOString()
    let punchId: string | null = null
    if (approve && adjustment.kind === 'missing_punch' && adjustment.time) {
      const recorded = await this.deps.repository.recordPunch({
        id: this.newId(),
        personId: adjustment.personId,
        at: zonedInstant(adjustment.date, adjustment.time, this.deps.timeZone),
        channel: 'adjustment',
      })
      punchId = recorded.id
    }
    const decided: Adjustment = {
      ...adjustment,
      status: approve ? 'approved' : 'declined',
      decidedBy: viewer.personId,
      decidedAt,
      punchId,
    }
    await this.deps.repository.updateAdjustment(decided)
    return decided
  }

  private assertBackOffice(viewer: Viewer) {
    if (!hasRole(viewer, backOffice)) throw new OwnClockError('forbidden')
  }

  async company(viewer: Viewer, month: string) {
    this.assertBackOffice(viewer)
    if (!monthPattern.test(month)) throw new OwnClockError('invalid')
    const ctx = await this.context()
    const range = monthOf(`${month}-01`)
    const reader: Reader = { personId: viewer.personId, purpose: 'time_clock' }
    const current = (await this.deps.people.listPeople()).filter(
      (person) => person.status !== 'offboarded' && person.status !== 'candidate_hired',
    )
    const people: Person[] = []
    for (const person of current) {
      const required =
        this.source === 'colmeia'
          ? this.punchesPerson(ctx, person.id)
          : await this.requiredNow(ctx, reader, person.id, range.from)
      if (required) people.push(person)
    }
    const adjustments = await this.deps.repository.listAdjustments(reader, {
      personIds: people.map((person) => person.id),
      from: range.from,
      to: range.to,
    })
    const rows: CompanyRow[] = []
    for (const person of people) {
      const own = adjustments.filter((item) => item.personId === person.id)
      const { days, totals } = await this.mirrorOf(reader, ctx, person.id, range.from, range.to, own)
      const pendingAdjustments = own.filter((item) => item.status === 'pending').length
      const firstDay = (test: (day: MirrorDay) => boolean) => days.find(test)?.date ?? null
      const adjustedDates = new Set(own.filter((item) => item.status === 'pending').map((item) => item.date))
      const absence = firstDay((day) => day.flags.includes('absent') && !adjustedDates.has(day.date))
      const timeOff = firstDay((day) => day.dayOff === 'vacation' || day.dayOff === 'day_off')
      const pending: CompanyRow['pending'] =
        pendingAdjustments > 0
          ? { kind: 'adjustment_pending', date: own.find((item) => item.status === 'pending')?.date ?? null }
          : absence
            ? { kind: 'absence', date: absence }
            : totals.incompleteDays > 0
              ? { kind: 'incomplete', date: firstDay((day) => day.flags.includes('incomplete')) }
              : totals.shortBreakDays > 0
                ? { kind: 'short_break', date: firstDay((day) => day.flags.includes('short_break')) }
                : timeOff
                  ? { kind: 'time_off', date: timeOff }
                  : null
      rows.push({
        personId: person.id,
        name: displayName(person),
        teamId: person.teamId,
        expectedMinutes: totals.expectedMinutes,
        workedMinutes: totals.workedMinutes,
        overtimeMinutes: totals.overtimeMinutes,
        shortMinutes: totals.shortMinutes,
        absences: totals.absences,
        incompleteDays: totals.incompleteDays,
        shortBreakDays: totals.shortBreakDays,
        pendingAdjustments,
        pending,
      })
    }
    rows.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
    const sum = (pick: (row: CompanyRow) => number) => rows.reduce((total, row) => total + pick(row), 0)
    const today = this.today()
    return {
      ...this.sourceView(),
      month,
      enabled: await this.enabledNow(ctx, today),
      startsOn: ctx.settings.startsOn,
      overtime: ctx.settings.overtime,
      closing: (await this.deps.repository.getClosing(month)) ?? null,
      canClose: this.source === 'colmeia' && month <= today.slice(0, 7),
      totals: {
        people: rows.length,
        absences: sum((row) => row.absences),
        overtimeMinutes: sum((row) => row.overtimeMinutes),
        shortMinutes: sum((row) => row.shortMinutes),
        incompleteDays: sum((row) => row.incompleteDays),
        shortBreakDays: sum((row) => row.shortBreakDays),
        pendingAdjustments: sum((row) => row.pendingAdjustments),
      },
      rows,
    }
  }

  async close(viewer: Viewer, month: string): Promise<MonthClosing> {
    this.assertBackOffice(viewer)
    this.assertOwn()
    if (!monthPattern.test(month) || month > this.today().slice(0, 7)) throw new OwnClockError('invalid')
    const current = await this.deps.repository.getClosing(month)
    if (current?.status === 'closed') throw new OwnClockError('already_closed')
    const closing: MonthClosing = {
      month,
      status: 'closed',
      closedBy: viewer.personId,
      closedAt: this.now().toISOString(),
      reopenedBy: null,
      reopenedAt: null,
    }
    await this.deps.repository.saveClosing(closing)
    return closing
  }

  async reopen(viewer: Viewer, month: string): Promise<MonthClosing> {
    this.assertBackOffice(viewer)
    this.assertOwn()
    const current = await this.deps.repository.getClosing(month)
    if (current?.status !== 'closed') throw new OwnClockError('not_closed')
    const reopened: MonthClosing = {
      ...current,
      status: 'reopened',
      reopenedBy: viewer.personId,
      reopenedAt: this.now().toISOString(),
    }
    await this.deps.repository.saveClosing(reopened)
    return reopened
  }

  async payrollCsv(viewer: Viewer, month: string): Promise<string> {
    this.assertOwn()
    const report = await this.company(viewer, month)
    const people = new Map((await this.deps.people.listPeople()).map((person) => [person.id, person]))
    const header = [
      'pessoa',
      'email',
      'previsto',
      'trabalhado',
      'horas_a_mais',
      'horas_a_menos',
      'faltas',
      'dias_incompletos',
      'intervalos_curtos',
      'ajustes_pendentes',
    ]
    const rows = report.rows.map((row) => [
      row.name,
      people.get(row.personId)?.workEmail ?? '',
      hours(row.expectedMinutes),
      hours(row.workedMinutes),
      hours(row.overtimeMinutes),
      hours(row.shortMinutes),
      String(row.absences),
      String(row.incompleteDays),
      String(row.shortBreakDays),
      String(row.pendingAdjustments),
    ])
    return `${[header, ...rows].map((row) => row.map(csvField).join(',')).join('\n')}\n`
  }

  async settings(viewer: Viewer) {
    this.assertBackOffice(viewer)
    const ctx = await this.context()
    const people = (await this.deps.people.listPeople()).filter(
      (person) => person.status !== 'offboarded' && person.status !== 'candidate_hired',
    )
    const types = new Map<string, number>()
    let withoutContract = 0
    let punching = 0
    const active = this.source === 'colmeia' ? null : this.deps.external?.activePeople()
    for (const person of people) {
      const type = ctx.contracts.get(person.id)?.contractType?.trim()
      if (type) types.set(type, (types.get(type) ?? 0) + 1)
      else withoutContract += 1
      if (this.source === 'colmeia' ? this.punchesPerson(ctx, person.id) : active?.has(person.id))
        punching += 1
    }
    const names = new Map(people.map((person) => [person.id, displayName(person)]))
    return {
      source: this.source,
      connection: this.source === 'colmeia' ? null : ((await this.deps.external?.status()) ?? null),
      settings: ctx.settings,
      contractTypes: [...types.entries()]
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'pt-BR')),
      withoutContractCount: withoutContract,
      punchingCount: punching,
      exceptions: [...ctx.rules.values()]
        .filter((rule) => names.has(rule.personId))
        .map((rule) => ({
          ...rule,
          name: names.get(rule.personId) ?? '',
          contractType: ctx.contracts.get(rule.personId)?.contractType ?? null,
        }))
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
    }
  }

  async saveSettings(viewer: Viewer, input: ClockSettingsInput) {
    this.assertBackOffice(viewer)
    await this.deps.repository.saveSettings({
      ...input,
      updatedBy: viewer.personId,
      updatedAt: this.now().toISOString(),
    })
    return this.settings(viewer)
  }

  async setRule(viewer: Viewer, personId: string, input: PersonRuleInput) {
    this.assertBackOffice(viewer)
    const lines = await this.deps.people.reportingLines()
    if (!lines.has(personId)) throw new OwnClockError('not_found')
    await this.deps.repository.saveRule({
      personId,
      ...input,
      updatedBy: viewer.personId,
      updatedAt: this.now().toISOString(),
    })
    return this.settings(viewer)
  }
}
