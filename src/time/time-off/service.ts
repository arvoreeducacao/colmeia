import { randomUUID } from 'node:crypto'
import { isLeaderOf, type ReportingLines } from '../../core/org.js'
import { canRead } from '../../core/policy.js'
import type { Person, Viewer } from '../../core/types.js'
import { addDays, eachDate, localDate } from '../clock.js'
import { holidaysBetween } from '../holidays.js'
import type { PeopleDirectory, TimelineWriter } from '../ports.js'
import type { TimeClockRepository } from '../repository.js'
import { canSeePersonTimeOff, timeOffBackOffice } from './access.js'
import type { TimeOffRepository } from './repository.js'
import {
  type AccrualPeriod,
  availableDays,
  type CltIssue,
  type CoverageCheck,
  calendarDays,
  checkCoverage,
  cltIssues,
  type DateRange,
  isContractor,
  isRestDay,
  overlaps,
  payrollVacationPeriods,
  periodToTake,
  presentByDate,
  suggestShift,
  type TimeOff,
  type TimeOffKind,
  type VacationAnswers,
  type VacationPeriod,
  vacationPeriods,
  withoutLaborDeadlines,
} from './rules.js'

export type TimeOffErrorCode =
  | 'not_found'
  | 'forbidden'
  | 'invalid_dates'
  | 'in_the_past'
  | 'overlap'
  | 'not_pending'
  | 'clt_rules'
  | 'short_notice'
  | 'missing_answers'
  | 'no_balance'

export class TimeOffError extends Error {
  constructor(
    readonly code: TimeOffErrorCode,
    readonly issues: CltIssue[] = [],
  ) {
    super(code)
  }
}

export type TimeOffDeps = {
  repository: TimeOffRepository
  leaves: Pick<TimeClockRepository, 'listLeaves'>
  people: PeopleDirectory
  timeline: TimelineWriter
  timeZone: string
  extraDaysOff: readonly string[]
  vacationNoticeDays?: number
  now?: () => Date
  newId?: () => string
  onRequested?: (request: TimeOffRequested) => Promise<void>
  onDecided?: (decision: TimeOffDecided) => Promise<void>
}

export type TimeOffRequested = {
  id: string
  personId: string
  kind: TimeOffKind
  startDate: string
  endDate: string
  sellDays: boolean | null
  thirteenthAdvance: boolean | null
}

export type TimeOffDecided = TimeOffRequested & {
  status: 'approved' | 'declined'
  requestedStartDate: string
  requestedEndDate: string
  decidedBy: string
}

export type BoardScope = 'mine' | 'team' | 'company'

export type BoardItem = {
  id: string
  kind: TimeOffKind | 'leave'
  status: 'approved' | 'pending'
  startDate: string
  endDate: string
  days: number
  belowMinimum: boolean
}

export type PendingCard = {
  id: string
  personId: string
  name: string
  kind: TimeOffKind
  startDate: string
  endDate: string
  days: number
  check: CoverageCheck
  cltIssues: CltIssue[]
  suggestion: DateRange | null
  canDecide: boolean
  estimatedBalance: boolean
}

export type Board = {
  scope: BoardScope
  teamId: string | null
  from: string
  to: string
  dates: { date: string; rest: boolean; holiday: boolean }[]
  people: { id: string; name: string; teamId: string | null; items: BoardItem[] }[]
  coverage: { date: string; present: number | null }[]
  minimum: number | null
  pending: PendingCard[]
  balancesDue: {
    personId: string
    name: string
    remainingDays: number
    deadline: string
    estimated: boolean
    scheduled: DateRange | null
  }[]
  stats: { approvedInWindow: number; pendingToDecide: number; balancesDueSoon: number; teamSize: number }
}

export type PersonTimeOff = {
  personId: string
  requests: {
    id: string
    kind: TimeOffKind
    status: 'pending' | 'approved'
    startDate: string
    endDate: string
    days: number
  }[]
  periods: VacationPeriod[]
}

const activeStatuses = new Set<Person['status']>(['active', 'on_leave', 'onboarding'])
const backOfficeRoles = timeOffBackOffice
const maxVacationDays = 30
const balanceHorizonDays = 90
const leaveHorizonDays = 365

const displayName = (person: Person) => person.preferredName ?? person.name
const brDate = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(0, 4)}`
const hasRole = (viewer: Viewer, roles: readonly string[]) =>
  viewer.roles.some((role) => roles.includes(role))

export function approvalSummary(timeOff: Pick<TimeOff, 'kind' | 'startDate' | 'endDate'>): string {
  const days = calendarDays(timeOff)
  if (timeOff.kind === 'vacation') {
    return `Férias aprovadas de ${brDate(timeOff.startDate)} a ${brDate(timeOff.endDate)} (${days} ${days === 1 ? 'dia' : 'dias'})`
  }
  if (days === 1) return `Folga aprovada em ${brDate(timeOff.startDate)}`
  return `Folga aprovada de ${brDate(timeOff.startDate)} a ${brDate(timeOff.endDate)}`
}

export type PayrollItem = {
  id: string
  person: { id: string; name: string }
  workEmail: string
  kind: TimeOff['kind']
  startDate: string
  endDate: string
  days: number
  decidedAt: string | null
  sellDays: boolean | null
  thirteenthAdvance: boolean | null
}

export type PayrollBatch = {
  sentAt: string
  sentBy: { id: string; name: string } | null
  items: PayrollItem[]
}

const SENT_HISTORY_DAYS = 365

const payrollItem = (
  timeOff: TimeOff,
  person: Pick<Person, 'name' | 'workEmail'> | undefined,
): PayrollItem => ({
  id: timeOff.id,
  person: { id: timeOff.personId, name: person?.name ?? '' },
  workEmail: person?.workEmail ?? '',
  kind: timeOff.kind,
  startDate: timeOff.startDate,
  endDate: timeOff.endDate,
  days: calendarDays(timeOff),
  decidedAt: timeOff.decidedAt,
  sellDays: timeOff.sellDays ?? null,
  thirteenthAdvance: timeOff.thirteenthAdvance ?? null,
})

export class TimeOffService {
  private readonly now: () => Date
  private readonly newId: () => string

  constructor(private readonly deps: TimeOffDeps) {
    this.now = deps.now ?? (() => new Date())
    this.newId = deps.newId ?? randomUUID
  }

  private today(): string {
    return localDate(this.now(), this.deps.timeZone)
  }

  private async holidays(from: string, to: string) {
    const imported = await this.deps.repository.listHolidays()
    return holidaysBetween(from, to, [...this.deps.extraDaysOff, ...imported])
  }

  private async validate(kind: TimeOffKind, range: DateRange) {
    if (range.startDate > range.endDate) throw new TimeOffError('invalid_dates')
    if (kind === 'vacation' && calendarDays(range) > maxVacationDays) throw new TimeOffError('invalid_dates')
    const issues = cltIssues(kind, range, await this.holidays(range.startDate, addDays(range.endDate, 2)))
    if (issues.length) throw new TimeOffError('clt_rules', issues)
  }

  private async ensureNoOverlap(personId: string, range: DateRange, ignoreId?: string) {
    const existing = await this.deps.repository.listForPeople([personId])
    const clash = existing.some(
      (item) =>
        item.id !== ignoreId &&
        (item.status === 'pending' || item.status === 'approved') &&
        overlaps(item, range),
    )
    if (clash) throw new TimeOffError('overlap')
  }

  private periodsOf(
    person: Pick<Person, 'startDate'> | undefined,
    accruals: readonly AccrualPeriod[],
    taken: readonly TimeOff[],
    today: string,
    contractType: string | null | undefined,
  ): VacationPeriod[] {
    const periods = accruals.length
      ? payrollVacationPeriods(accruals, today, taken)
      : person?.startDate
        ? vacationPeriods(person.startDate, today, taken)
        : []
    return isContractor(contractType) ? withoutLaborDeadlines(periods) : periods
  }

  get vacationNoticeDays(): number {
    return this.deps.vacationNoticeDays ?? 0
  }

  async request(
    viewer: Viewer,
    input: { kind: TimeOffKind } & DateRange & Partial<VacationAnswers>,
  ): Promise<TimeOff> {
    const range = { startDate: input.startDate, endDate: input.endDate }
    if (range.startDate < this.today()) throw new TimeOffError('in_the_past')
    const vacation = input.kind === 'vacation'
    if (vacation && input.sellDays === undefined) throw new TimeOffError('missing_answers')
    if (vacation && range.startDate < addDays(this.today(), this.vacationNoticeDays)) {
      throw new TimeOffError('short_notice')
    }
    await this.validate(input.kind, range)
    await this.ensureNoOverlap(viewer.personId, range)
    const accrualPeriodId = vacation ? await this.periodForRequest(viewer.personId, range) : null
    const timeOff: TimeOff = {
      id: this.newId(),
      personId: viewer.personId,
      kind: input.kind,
      status: 'pending',
      ...range,
      requestedStartDate: range.startDate,
      requestedEndDate: range.endDate,
      requestedBy: viewer.personId,
      requestedAt: this.now().toISOString(),
      decidedBy: null,
      decidedAt: null,
      sellDays: vacation ? (input.sellDays ?? false) : null,
      thirteenthAdvance: vacation ? (input.thirteenthAdvance ?? false) : null,
      accrualPeriodId,
    }
    await this.deps.repository.save(timeOff)
    await this.deps
      .onRequested?.({
        id: timeOff.id,
        personId: timeOff.personId,
        kind: timeOff.kind,
        startDate: timeOff.startDate,
        endDate: timeOff.endDate,
        sellDays: timeOff.sellDays ?? null,
        thirteenthAdvance: timeOff.thirteenthAdvance ?? null,
      })
      .catch(() => undefined)
    return timeOff
  }

  private async periodForRequest(personId: string, range: DateRange): Promise<string | null> {
    const accruals = await this.deps.repository.listAccrualPeriods([personId])
    if (accruals.length === 0) return null
    const booked = (await this.deps.repository.listForPeople([personId])).filter(
      (item) => item.kind === 'vacation' && (item.status === 'approved' || item.status === 'pending'),
    )
    const periods = payrollVacationPeriods(accruals, this.today(), booked)
    if (calendarDays(range) > availableDays(periods, range.startDate)) throw new TimeOffError('no_balance')
    return periodToTake(periods, range.startDate)?.id ?? null
  }

  canDecide(viewer: Viewer, personId: string, lines: ReportingLines): boolean {
    if (viewer.personId === personId) return false
    return hasRole(viewer, ['people_team']) || isLeaderOf(viewer.personId, personId, lines)
  }

  async decide(
    viewer: Viewer,
    id: string,
    decision: { approve: true; startDate?: string; endDate?: string } | { approve: false },
  ): Promise<TimeOff> {
    const timeOff = await this.deps.repository.get(id)
    if (!timeOff) throw new TimeOffError('not_found')
    if (!this.canDecide(viewer, timeOff.personId, await this.deps.people.reportingLines())) {
      throw new TimeOffError('forbidden')
    }
    if (timeOff.status !== 'pending') throw new TimeOffError('not_pending')
    const decided: TimeOff = { ...timeOff, decidedBy: viewer.personId, decidedAt: this.now().toISOString() }
    if (!decision.approve) {
      decided.status = 'declined'
      await this.deps.repository.save(decided)
      await this.tellDecided(decided)
      return decided
    }
    if (decision.startDate || decision.endDate) {
      const range = {
        startDate: decision.startDate ?? timeOff.startDate,
        endDate: decision.endDate ?? timeOff.endDate,
      }
      if (range.startDate < this.today()) throw new TimeOffError('in_the_past')
      await this.validate(timeOff.kind, range)
      await this.ensureNoOverlap(timeOff.personId, range, timeOff.id)
      decided.startDate = range.startDate
      decided.endDate = range.endDate
    }
    decided.status = 'approved'
    await this.deps.repository.save(decided)
    await this.appendApproved(decided)
    await this.tellDecided(decided)
    return decided
  }

  private async tellDecided(timeOff: TimeOff) {
    if (timeOff.status !== 'approved' && timeOff.status !== 'declined') return
    await this.deps
      .onDecided?.({
        id: timeOff.id,
        personId: timeOff.personId,
        kind: timeOff.kind,
        status: timeOff.status,
        startDate: timeOff.startDate,
        endDate: timeOff.endDate,
        requestedStartDate: timeOff.requestedStartDate,
        requestedEndDate: timeOff.requestedEndDate,
        decidedBy: timeOff.decidedBy ?? '',
        sellDays: timeOff.sellDays ?? null,
        thirteenthAdvance: timeOff.thirteenthAdvance ?? null,
      })
      .catch(() => undefined)
  }

  async cancel(viewer: Viewer, id: string): Promise<TimeOff> {
    const timeOff = await this.deps.repository.get(id)
    if (!timeOff) throw new TimeOffError('not_found')
    if (timeOff.personId !== viewer.personId) throw new TimeOffError('forbidden')
    if (timeOff.status !== 'pending') throw new TimeOffError('not_pending')
    const cancelled: TimeOff = { ...timeOff, status: 'cancelled', decidedAt: this.now().toISOString() }
    await this.deps.repository.save(cancelled)
    return cancelled
  }

  async record(viewer: Viewer, input: { personId: string; kind: TimeOffKind } & DateRange): Promise<TimeOff> {
    if (!hasRole(viewer, backOfficeRoles)) throw new TimeOffError('forbidden')
    const lines = await this.deps.people.reportingLines()
    if (!lines.has(input.personId)) throw new TimeOffError('not_found')
    const range = { startDate: input.startDate, endDate: input.endDate }
    if (range.startDate > range.endDate) throw new TimeOffError('invalid_dates')
    await this.ensureNoOverlap(input.personId, range)
    const at = this.now().toISOString()
    const timeOff: TimeOff = {
      id: this.newId(),
      personId: input.personId,
      kind: input.kind,
      status: 'approved',
      ...range,
      requestedStartDate: range.startDate,
      requestedEndDate: range.endDate,
      requestedBy: viewer.personId,
      requestedAt: at,
      decidedBy: viewer.personId,
      decidedAt: at,
    }
    await this.deps.repository.save(timeOff)
    await this.appendApproved(timeOff)
    return timeOff
  }

  private async appendApproved(timeOff: TimeOff) {
    await this.deps.timeline.appendEvent({
      id: timeOff.id,
      personId: timeOff.personId,
      type: 'time_off_approved',
      occurredAt: timeOff.decidedAt ?? this.now().toISOString(),
      source: 'time',
      tier: 'general',
      summary: approvalSummary(timeOff),
      ref: `time:time-off:${timeOff.id}`,
    })
  }

  async setTeamMinimum(viewer: Viewer, teamId: string, minimum: number | null): Promise<void> {
    if (!hasRole(viewer, ['people_team'])) throw new TimeOffError('forbidden')
    await this.deps.repository.setTeamMinimum(teamId, minimum)
  }

  private async scopePeople(
    viewer: Viewer,
    scope: BoardScope,
    teamId: string | undefined,
    everyone: Person[],
    lines: ReportingLines,
  ) {
    const active = everyone.filter((person) => activeStatuses.has(person.status))
    const seesCompany = hasRole(viewer, backOfficeRoles)
    if (scope === 'company') {
      if (!seesCompany) throw new TimeOffError('forbidden')
      return active
    }
    if (scope === 'team') {
      const members = active.filter((person) => person.teamId === teamId)
      const allowed =
        seesCompany ||
        members.some(
          (person) => person.id === viewer.personId || isLeaderOf(viewer.personId, person.id, lines),
        )
      if (!allowed) throw new TimeOffError('forbidden')
      return members
    }
    const led = active.filter((person) => isLeaderOf(viewer.personId, person.id, lines))
    if (led.length) return led
    const self = everyone.find((person) => person.id === viewer.personId)
    if (!self) return []
    return active.filter(
      (person) => person.id === self.id || (self.teamId !== null && person.teamId === self.teamId),
    )
  }

  private async awayMap(personIds: readonly string[], items: readonly TimeOff[], today: string) {
    const away = new Map<string, Set<string>>()
    const mark = (personId: string, range: DateRange) => {
      const dates = away.get(personId) ?? new Set<string>()
      for (const date of eachDate(range.startDate, range.endDate)) dates.add(date)
      away.set(personId, dates)
    }
    for (const item of items) if (item.status === 'approved') mark(item.personId, item)
    for (const personId of personIds) {
      for (const leave of await this.deps.leaves.listLeaves(personId)) {
        mark(personId, {
          startDate: leave.startDate,
          endDate: leave.endDate ?? addDays(today, leaveHorizonDays),
        })
      }
    }
    return away
  }

  async board(
    viewer: Viewer,
    options: { scope: BoardScope; teamId?: string; from?: string; days?: number },
  ): Promise<Board> {
    const today = this.today()
    const from = options.from ?? today
    const to = addDays(from, (options.days ?? 28) - 1)
    const everyone = await this.deps.people.listPeople()
    const lines = await this.deps.people.reportingLines()
    const shown = await this.scopePeople(viewer, options.scope, options.teamId, everyone, lines)
    const byId = new Map(everyone.map((person) => [person.id, person]))
    const teamIds = new Set(shown.map((person) => person.teamId).filter((id): id is string => id !== null))
    const teammates = everyone.filter(
      (person) => activeStatuses.has(person.status) && person.teamId !== null && teamIds.has(person.teamId),
    )
    const relevant = [...new Set([...shown, ...teammates].map((person) => person.id))]
    const items = await this.deps.repository.listForPeople(relevant)
    const away = await this.awayMap(relevant, items, today)
    const holidays = await this.holidays(addDays(from, -leaveHorizonDays), addDays(to, leaveHorizonDays))
    const minimums = new Map<string, number | null>()
    for (const id of teamIds) minimums.set(id, await this.deps.repository.getTeamMinimum(id))
    const singleTeam = teamIds.size === 1 ? [...teamIds][0] : undefined
    const seesEveryone = shown.every((person) => canSeePersonTimeOff(viewer, person.id, lines))
    const minimum = singleTeam && seesEveryone ? (minimums.get(singleTeam) ?? null) : null

    const membersOf = (person: Person) =>
      person.teamId ? teammates.filter((m) => m.teamId === person.teamId).map((m) => m.id) : [person.id]
    const minimumOf = (person: Person) => (person.teamId ? (minimums.get(person.teamId) ?? null) : null)

    const ownOnlyElsewhere = options.scope === 'mine'
    const shownIds = shown.map((person) => person.id)
    const accruals = await this.deps.repository.listAccrualPeriods(shownIds)
    const contracts = await this.deps.repository.listContractTypes(shownIds)
    const periodsFor = (person: Person) =>
      this.periodsOf(
        person,
        accruals.filter((accrual) => accrual.personId === person.id),
        items.filter(
          (item) => item.personId === person.id && item.kind === 'vacation' && item.status === 'approved',
        ),
        today,
        contracts.get(person.id),
      )
    const pending: PendingCard[] = []
    for (const item of items) {
      const person = byId.get(item.personId)
      if (item.status !== 'pending' || !person || !shown.some((p) => p.id === person.id)) continue
      if (ownOnlyElsewhere && person.id === viewer.personId) continue
      if (!canSeePersonTimeOff(viewer, person.id, lines)) continue
      const canDecide = this.canDecide(viewer, person.id, lines)
      const seesTeam = canDecide || seesEveryone
      const members = membersOf(person)
      const teamMinimum = minimumOf(person)
      pending.push({
        id: item.id,
        personId: person.id,
        name: displayName(person),
        kind: item.kind,
        startDate: item.startDate,
        endDate: item.endDate,
        days: calendarDays(item),
        check:
          person.teamId && seesTeam
            ? checkCoverage(person.id, item, members, away, teamMinimum, holidays)
            : { minimum: null, lowestPresent: null, shortDays: [] },
        cltIssues: cltIssues(item.kind, item, holidays),
        suggestion: seesTeam
          ? suggestShift(item.kind, person.id, item, members, away, teamMinimum, holidays, today)
          : null,
        canDecide,
        estimatedBalance:
          item.kind === 'vacation' &&
          periodsFor(person).some((period) => period.estimated && period.acquiredFrom <= item.startDate),
      })
    }
    const pendingShort = new Map(pending.map((card) => [card.id, card.check.shortDays.length > 0]))

    const people = shown.map((person) => {
      const seesAll = canSeePersonTimeOff(viewer, person.id, lines)
      const own = items.filter(
        (item) =>
          item.personId === person.id &&
          (item.status === 'approved' || item.status === 'pending') &&
          (seesAll || (item.status === 'approved' && item.kind === 'vacation')) &&
          overlaps(item, { startDate: from, endDate: to }),
      )
      const boardItems: BoardItem[] = own.map((item) => ({
        id: item.id,
        kind: item.kind,
        status: item.status as 'approved' | 'pending',
        startDate: item.startDate,
        endDate: item.endDate,
        days: calendarDays(item),
        belowMinimum: pendingShort.get(item.id) ?? false,
      }))
      return { id: person.id, name: displayName(person), teamId: person.teamId, items: boardItems }
    })
    for (const row of people) {
      if (!canRead(viewer, row.id, 'health', lines)) continue
      for (const leave of await this.deps.leaves.listLeaves(row.id)) {
        const range = {
          startDate: leave.startDate,
          endDate: leave.endDate ?? addDays(today, leaveHorizonDays),
        }
        if (!overlaps(range, { startDate: from, endDate: to })) continue
        row.items.push({
          id: leave.id,
          kind: 'leave',
          status: 'approved',
          ...range,
          days: calendarDays(range),
          belowMinimum: false,
        })
      }
      row.items.sort((a, b) => a.startDate.localeCompare(b.startDate))
    }

    const dates = eachDate(from, to)
    const present = presentByDate(
      shown.map((person) => person.id),
      away,
      dates,
      holidays,
    )

    const horizon = addDays(today, balanceHorizonDays)
    const balancesDue: Board['balancesDue'] = []
    for (const person of shown) {
      if (!canSeePersonTimeOff(viewer, person.id, lines)) continue
      if (ownOnlyElsewhere && person.id === viewer.personId) continue
      const vacations = items.filter((item) => item.personId === person.id && item.kind === 'vacation')
      const upcoming = vacations
        .filter(
          (item) => (item.status === 'approved' || item.status === 'pending') && item.startDate >= today,
        )
        .sort((a, b) => a.startDate.localeCompare(b.startDate))[0]
      for (const period of periodsFor(person)) {
        if (period.inProgress || period.remainingDays === 0 || period.deadline === null) continue
        if (period.deadline > horizon || (period.deadline < today && !period.id)) continue
        balancesDue.push({
          personId: person.id,
          name: displayName(person),
          remainingDays: period.remainingDays,
          deadline: period.deadline,
          estimated: period.estimated,
          scheduled: upcoming ? { startDate: upcoming.startDate, endDate: upcoming.endDate } : null,
        })
      }
    }
    balancesDue.sort((a, b) => a.deadline.localeCompare(b.deadline))

    return {
      scope: options.scope,
      teamId: singleTeam ?? null,
      from,
      to,
      dates: dates.map((date) => ({ date, rest: isRestDay(date, holidays), holiday: holidays.has(date) })),
      people,
      coverage: dates.map((date) => ({ date, present: seesEveryone ? (present.get(date) ?? null) : null })),
      minimum,
      pending: pending.sort(
        (a, b) => Number(b.canDecide) - Number(a.canDecide) || a.startDate.localeCompare(b.startDate),
      ),
      balancesDue,
      stats: {
        approvedInWindow: people.reduce(
          (sum, row) =>
            sum + row.items.filter((item) => item.kind !== 'leave' && item.status === 'approved').length,
          0,
        ),
        pendingToDecide: pending.filter((card) => card.canDecide).length,
        balancesDueSoon: balancesDue.length,
        teamSize: shown.length,
      },
    }
  }

  async mine(
    viewer: Viewer,
  ): Promise<{ requests: TimeOff[]; periods: VacationPeriod[]; vacationNoticeDays: number }> {
    return { ...(await this.summary(viewer.personId)), vacationNoticeDays: this.vacationNoticeDays }
  }

  async ofPerson(viewer: Viewer, personId: string): Promise<PersonTimeOff> {
    const lines = await this.deps.people.reportingLines()
    if (!lines.has(personId)) throw new TimeOffError('not_found')
    if (!canSeePersonTimeOff(viewer, personId, lines)) throw new TimeOffError('forbidden')
    const { requests, periods } = await this.summary(personId)
    return {
      personId,
      periods: periods.filter((period) => !period.inProgress),
      requests: requests.flatMap((item) =>
        item.status === 'pending' || item.status === 'approved'
          ? [
              {
                id: item.id,
                kind: item.kind,
                status: item.status,
                startDate: item.startDate,
                endDate: item.endDate,
                days: calendarDays(item),
              },
            ]
          : [],
      ),
    }
  }

  private async summary(personId: string): Promise<{ requests: TimeOff[]; periods: VacationPeriod[] }> {
    const requests = await this.deps.repository.listForPeople([personId])
    const person = (await this.deps.people.listPeople()).find((p) => p.id === personId)
    const taken = requests.filter((item) => item.kind === 'vacation' && item.status === 'approved')
    const accruals = await this.deps.repository.listAccrualPeriods([personId])
    const contractType = (await this.deps.repository.listContractTypes([personId])).get(personId)
    const today = this.today()
    return {
      requests: requests
        .filter((item) => item.status === 'pending' || item.endDate >= addDays(today, -365))
        .sort((a, b) => b.startDate.localeCompare(a.startDate)),
      periods: this.periodsOf(person, accruals, taken, today, contractType).filter((period) =>
        period.deadline === null
          ? period.inProgress || period.remainingDays > 0
          : period.deadline >= today || (Boolean(period.id) && period.remainingDays > 0),
      ),
    }
  }

  async payroll(viewer: Viewer): Promise<PayrollItem[]> {
    if (!hasRole(viewer, backOfficeRoles)) throw new TimeOffError('forbidden')
    const people = new Map((await this.deps.people.listPeople()).map((person) => [person.id, person]))
    return (await this.deps.repository.listUnsentToPayroll()).map((timeOff) =>
      payrollItem(timeOff, people.get(timeOff.personId)),
    )
  }

  async payrollSent(viewer: Viewer): Promise<PayrollBatch[]> {
    if (!hasRole(viewer, backOfficeRoles)) throw new TimeOffError('forbidden')
    const people = new Map((await this.deps.people.listPeople()).map((person) => [person.id, person]))
    const since = new Date(this.now().getTime() - SENT_HISTORY_DAYS * 86_400_000).toISOString()
    const batches = new Map<string, PayrollBatch>()
    for (const { timeOff, sentAt, sentBy } of await this.deps.repository.listSentToPayroll(since)) {
      const key = `${sentAt} ${sentBy}`
      const batch = batches.get(key) ?? {
        sentAt,
        sentBy: sentBy ? { id: sentBy, name: people.get(sentBy)?.name ?? '' } : null,
        items: [],
      }
      batch.items.push(payrollItem(timeOff, people.get(timeOff.personId)))
      batches.set(key, batch)
    }
    return [...batches.values()]
  }

  async payrollSentCsv(viewer: Viewer, sentAt: string): Promise<string | null> {
    const items = (await this.payrollSent(viewer))
      .filter((batch) => batch.sentAt === sentAt)
      .flatMap((batch) => batch.items)
    return items.length > 0 ? payrollSheet(items) : null
  }

  async payrollCsv(viewer: Viewer): Promise<string> {
    return payrollSheet(await this.payroll(viewer))
  }

  async markSentToPayroll(viewer: Viewer, ids: readonly string[]): Promise<{ sent: number }> {
    if (!hasRole(viewer, backOfficeRoles)) throw new TimeOffError('forbidden')
    const sent = await this.deps.repository.markSentToPayroll(ids, viewer.personId, this.now().toISOString())
    return { sent }
  }

  async exportApproved(viewer: Viewer, from: string, to: string): Promise<string> {
    if (!hasRole(viewer, backOfficeRoles)) throw new TimeOffError('forbidden')
    const people = new Map((await this.deps.people.listPeople()).map((person) => [person.id, person]))
    const rows = (await this.deps.repository.listApprovedBetween(from, to)).map((item) => {
      const person = people.get(item.personId)
      return [
        person?.name ?? item.personId,
        person?.workEmail ?? '',
        item.kind === 'vacation' ? 'férias' : 'folga',
        item.startDate,
        item.endDate,
        String(calendarDays(item)),
        item.decidedAt ?? '',
      ]
    })
    const header = ['pessoa', 'email', 'tipo', 'inicio', 'fim', 'dias', 'aprovado_em']
    return `${[header, ...rows].map((row) => row.map(csvField).join(',')).join('\n')}\n`
  }
}

function payrollSheet(items: readonly PayrollItem[]): string {
  const header = [
    'pessoa',
    'email',
    'tipo',
    'inicio',
    'fim',
    'dias',
    'aprovado_em',
    'vende_dias',
    'adiantamento_13',
  ]
  const rows = items.map((item) => [
    item.person.name,
    item.workEmail,
    item.kind === 'vacation' ? 'férias' : 'folga',
    item.startDate,
    item.endDate,
    String(item.days),
    item.decidedAt ?? '',
    answer(item.sellDays),
    answer(item.thirteenthAdvance),
  ])
  return `${[header, ...rows].map((row) => row.map(csvField).join(',')).join('\n')}\n`
}

function answer(value: boolean | null): string {
  if (value === null) return ''
  return value ? 'sim' : 'não'
}

function csvField(value: string): string {
  const safe = /^[=+\-@]/.test(value) ? `'${value}` : value
  return /[",\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe
}
