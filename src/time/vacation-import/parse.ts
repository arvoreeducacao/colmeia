import {
  assignTabs,
  type Columns,
  findHeader,
  holidaysSpec,
  mapColumns,
  missingColumns,
  settingsSpec,
  specs,
  type TableName,
  type TableSpec,
} from './layout.js'
import type { Cell, RawTab } from './source.js'
import {
  calendarDate,
  decimal,
  email,
  emails,
  flag,
  instant,
  normalize,
  type PeriodHint,
  periodHint,
  type RequestStatus,
  requestStatus,
  text,
} from './values.js'

export type SheetPerson = {
  email: string
  employer: string | null
  contractType: string | null
  team: string | null
  position: string | null
  startDate: string | null
  payrollCode: string | null
  leaderEmail: string | null
  active: boolean
}

export type SheetAccrualPeriod = {
  email: string
  startDate: string
  endDate: string
  entitledDays: number
  payrollTakenDays: number
  concessionDeadline: string | null
  origin: 'payroll' | 'calculated'
  baseDate: string | null
}

export type SheetRequest = {
  key: string
  email: string
  createdAt: string | null
  period: PeriodHint | null
  startDate: string
  endDate: string
  days: number | null
  soldDays: number | null
  paymentDate: string | null
  note: string | null
  status: RequestStatus
  leaderEmail: string | null
  decidedByEmail: string | null
  decidedAt: string | null
  leaderComment: string | null
  sentToAccountant: boolean
  sentToAccountantAt: string | null
}

export type SheetHoliday = { date: string; name: string | null }

export type SheetSettings = {
  payrollAdminEmails?: string[]
  defaultApproverEmail?: string | null
  minimumNoticeDays?: number | null
}

export type TableLayout = {
  tab: string | null
  rows: number
  missingColumns: string[]
  unknownHeaders: string[]
}

export type ParsedSheet = {
  people: SheetPerson[]
  accrualPeriods: SheetAccrualPeriod[]
  requests: SheetRequest[]
  holidays: SheetHoliday[]
  settings: SheetSettings
  layout: Record<TableName, TableLayout>
  unusedTabs: string[]
  rejected: Record<TableName, Record<string, number>>
}

type Row = readonly Cell[]

const isBlank = (row: Row) => row.every((cell) => text(cell) === null)

function body<S extends TableSpec<string>>(spec: S, tab: RawTab | undefined, minimum: number) {
  if (!tab) return undefined
  const header = findHeader(spec, tab.rows, minimum)
  if (!header) return { columns: {} as Columns<S>, unknown: [], rows: [] as Row[] }
  return {
    columns: header.columns,
    unknown: header.unknown,
    rows: tab.rows.slice(header.index + 1).filter((row) => !isBlank(row)),
  }
}

const cellOf = <S extends TableSpec<string>>(columns: Columns<S>, row: Row, field: keyof Columns<S>) => {
  const index = columns[field]
  return index === undefined ? null : (row[index] ?? null)
}

function originOf(cell: Cell): SheetAccrualPeriod['origin'] {
  const value = normalize(text(cell) ?? '')
  return /folha|payroll|relatorio|report/.test(value) ? 'payroll' : 'calculated'
}

function activeOf(cell: Cell): boolean {
  const value = flag(cell)
  if (value !== null) return value
  const normalized = normalize(text(cell) ?? '')
  return !/inativ|deslig|demit|offboard|inactive/.test(normalized)
}

function settingsFrom(tab: RawTab | undefined): SheetSettings {
  if (!tab) return {}
  const found: Partial<Record<keyof typeof settingsSpec.columns, Cell[]>> = {}
  const header = findHeader(settingsSpec, tab.rows, 2)
  if (header) {
    for (const [field, index] of Object.entries(header.columns) as [
      keyof typeof settingsSpec.columns,
      number,
    ][]) {
      found[field] = tab.rows
        .slice(header.index + 1)
        .map((row) => row[index] ?? null)
        .filter((cell) => text(cell) !== null)
    }
  }
  let last: keyof typeof settingsSpec.columns | undefined
  for (const row of header ? [] : tab.rows) {
    const firstIndex = row.findIndex((cell) => text(cell) !== null)
    if (firstIndex < 0) continue
    const label = text(row[firstIndex] ?? null) ?? ''
    const { columns } = label.includes('@') ? { columns: {} } : mapColumns(settingsSpec, [label])
    const field = (Object.keys(columns) as (keyof typeof settingsSpec.columns)[])[0]
    const values = row.slice(firstIndex + 1).filter((cell) => text(cell) !== null)
    if (!field) {
      if (firstIndex > 0 && last) found[last] = [...(found[last] ?? []), row[firstIndex] ?? null, ...values]
      continue
    }
    last = found[field] ? undefined : field
    if (!found[field]) found[field] = values
  }
  const settings: SheetSettings = {}
  if (found.payrollAdmins) settings.payrollAdminEmails = [...new Set(found.payrollAdmins.flatMap(emails))]
  if (found.defaultApprover) settings.defaultApproverEmail = found.defaultApprover.flatMap(emails)[0] ?? null
  if (found.minimumNotice) {
    const days = found.minimumNotice.map(decimal).find((value) => value !== null)
    settings.minimumNoticeDays = days === undefined ? null : Math.round(days)
  }
  return settings
}

function holidaysFrom(tab: RawTab | undefined, count: (reason: string) => void) {
  const holidays: SheetHoliday[] = []
  if (!tab) return undefined
  const header = findHeader(holidaysSpec, tab.rows, 1)
  const columns = header?.columns ?? { date: 0, name: 1 }
  const rows = (header ? tab.rows.slice(header.index + 1) : tab.rows).filter((row) => !isBlank(row))
  const parsed = { holidays, columns, unknown: header?.unknown ?? [], rows }
  if (columns.date === undefined) return parsed
  for (const row of rows) {
    const date = calendarDate(row[columns.date] ?? null)
    if (!date) {
      count('invalid_date')
      continue
    }
    if (columns.considered !== undefined && flag(row[columns.considered] ?? null) === false) {
      count('not_considered')
      continue
    }
    holidays.push({ date, name: columns.name === undefined ? null : text(row[columns.name] ?? null) })
  }
  return parsed
}

export function parseVacationSheet(tabs: readonly RawTab[], timeZone: string): ParsedSheet {
  const assigned = assignTabs(tabs)
  const rejected: ParsedSheet['rejected'] = {
    people: {},
    accrualPeriods: {},
    requests: {},
    holidays: {},
    settings: {},
  }
  const reject = (table: TableName) => (reason: string) => {
    rejected[table][reason] = (rejected[table][reason] ?? 0) + 1
  }

  const peopleTab = body(specs.people, assigned.people, 1)
  const people: SheetPerson[] = []
  const seenPeople = new Set<string>()
  if (peopleTab && missingColumns(specs.people, peopleTab.columns).length === 0) {
    const cell = (row: Row, field: keyof typeof specs.people.columns) => cellOf(peopleTab.columns, row, field)
    for (const row of peopleTab.rows) {
      const address = email(cell(row, 'email'))
      if (!address) {
        reject('people')('missing_email')
        continue
      }
      if (seenPeople.has(address)) {
        reject('people')('duplicate')
        continue
      }
      seenPeople.add(address)
      people.push({
        email: address,
        employer: text(cell(row, 'employer')),
        contractType: text(cell(row, 'contractType')),
        team: text(cell(row, 'team')),
        position: text(cell(row, 'position')),
        startDate: calendarDate(cell(row, 'startDate')),
        payrollCode: text(cell(row, 'payrollCode')),
        leaderEmail: email(cell(row, 'leaderEmail')),
        active: peopleTab.columns.active === undefined ? true : activeOf(cell(row, 'active')),
      })
    }
  }

  const periodsTab = body(specs.accrualPeriods, assigned.accrualPeriods, 2)
  const accrualPeriods: SheetAccrualPeriod[] = []
  const seenPeriods = new Set<string>()
  if (periodsTab && missingColumns(specs.accrualPeriods, periodsTab.columns).length === 0) {
    const cell = (row: Row, field: keyof typeof specs.accrualPeriods.columns) =>
      cellOf(periodsTab.columns, row, field)
    for (const row of periodsTab.rows) {
      const address = email(cell(row, 'email'))
      const startDate = calendarDate(cell(row, 'startDate'))
      const endDate = calendarDate(cell(row, 'endDate'))
      const entitledDays = decimal(cell(row, 'entitledDays'))
      const payrollTakenDays = decimal(cell(row, 'payrollTakenDays')) ?? 0
      if (!address) {
        reject('accrualPeriods')('missing_email')
        continue
      }
      if (!startDate || !endDate || startDate > endDate) {
        reject('accrualPeriods')('invalid_dates')
        continue
      }
      if (
        entitledDays === null ||
        entitledDays < 0 ||
        entitledDays > 9999 ||
        payrollTakenDays < 0 ||
        payrollTakenDays > 9999
      ) {
        reject('accrualPeriods')('invalid_days')
        continue
      }
      const key = `${address}|${startDate}`
      if (seenPeriods.has(key)) {
        reject('accrualPeriods')('duplicate')
        continue
      }
      seenPeriods.add(key)
      accrualPeriods.push({
        email: address,
        startDate,
        endDate,
        entitledDays,
        payrollTakenDays,
        concessionDeadline: calendarDate(cell(row, 'concessionDeadline')),
        origin: originOf(cell(row, 'origin')),
        baseDate: calendarDate(cell(row, 'baseDate')),
      })
    }
  }

  const requestsTab = body(specs.requests, assigned.requests, 2)
  const requests: SheetRequest[] = []
  const seenRequests = new Set<string>()
  if (requestsTab && missingColumns(specs.requests, requestsTab.columns).length === 0) {
    const cell = (row: Row, field: keyof typeof specs.requests.columns) =>
      cellOf(requestsTab.columns, row, field)
    for (const row of requestsTab.rows) {
      const address = email(cell(row, 'email'))
      const startDate = calendarDate(cell(row, 'startDate'))
      const endDate = calendarDate(cell(row, 'endDate'))
      const status = requestStatus(cell(row, 'status'))
      if (!address) {
        reject('requests')('missing_email')
        continue
      }
      if (!startDate || !endDate || startDate > endDate) {
        reject('requests')('invalid_dates')
        continue
      }
      if (!status) {
        reject('requests')('unknown_status')
        continue
      }
      const createdAt = instant(cell(row, 'createdAt'), timeZone)
      const id = text(cell(row, 'id'))
      const key = id ? `id|${id}` : createdAt ? `${address}|${createdAt}` : `${address}|start|${startDate}`
      if (seenRequests.has(key)) {
        reject('requests')('duplicate')
        continue
      }
      seenRequests.add(key)
      const sentToAccountantAt = instant(cell(row, 'sentToAccountantAt'), timeZone)
      const soldDays = decimal(cell(row, 'soldDays'))
      requests.push({
        key,
        email: address,
        createdAt,
        period: periodHint(cell(row, 'period')),
        startDate,
        endDate,
        days: decimal(cell(row, 'days')),
        soldDays: soldDays === null ? null : Math.round(soldDays),
        paymentDate: calendarDate(cell(row, 'paymentDate')),
        note: text(cell(row, 'note')),
        status,
        leaderEmail: email(cell(row, 'leaderEmail')),
        decidedByEmail: email(cell(row, 'decidedBy')),
        decidedAt: instant(cell(row, 'decidedAt'), timeZone),
        leaderComment: text(cell(row, 'leaderComment')),
        sentToAccountant: flag(cell(row, 'sentToAccountant')) ?? sentToAccountantAt !== null,
        sentToAccountantAt,
      })
    }
  }

  const holidaysTab = holidaysFrom(assigned.holidays, reject('holidays'))
  const settings = settingsFrom(assigned.settings)

  const layoutOf = <S extends TableSpec<string>>(
    spec: S,
    tab: RawTab | undefined,
    parsed: { columns: Columns<S>; unknown: string[]; rows: readonly Row[] } | undefined,
  ): TableLayout => ({
    tab: tab?.name ?? null,
    rows: parsed?.rows.length ?? 0,
    missingColumns: tab && parsed ? missingColumns(spec, parsed.columns) : [],
    unknownHeaders: parsed?.unknown ?? [],
  })

  const used = new Set(Object.values(assigned))
  return {
    people,
    accrualPeriods,
    requests,
    holidays: holidaysTab?.holidays ?? [],
    settings,
    layout: {
      people: layoutOf(specs.people, assigned.people, peopleTab),
      accrualPeriods: layoutOf(specs.accrualPeriods, assigned.accrualPeriods, periodsTab),
      requests: layoutOf(specs.requests, assigned.requests, requestsTab),
      holidays: layoutOf(specs.holidays, assigned.holidays, holidaysTab),
      settings: { tab: assigned.settings?.name ?? null, rows: 0, missingColumns: [], unknownHeaders: [] },
    },
    unusedTabs: tabs.filter((tab) => !used.has(tab)).map((tab) => tab.name),
    rejected,
  }
}
