import type { Person } from '../../core/types.js'
import type { TimelineWriter } from '../ports.js'
import { stableId } from '../stable-id.js'
import { calendarDays } from '../time-off/rules.js'
import { approvalSummary } from '../time-off/service.js'
import type { TableName } from './layout.js'
import { parseVacationSheet, type SheetRequest, type TableLayout } from './parse.js'
import { sourceName, type VacationSource } from './source.js'
import {
  type AccrualPeriodRecord,
  type ImportedRequest,
  type ImportKind,
  importKey,
  type SettingRecord,
  type VacationImportStore,
} from './store.js'

export type VacationImportDeps = {
  source: VacationSource
  store: VacationImportStore
  people: { listPeople(): Promise<Person[]> }
  timeline: TimelineWriter
  fingerprint: (value: string) => string
  timeZone: string
  write: boolean
}

export type TableReport = Omit<TableLayout, 'unknownHeaders'> & {
  unknownHeaders: number
  imported: number
  unchanged: number
  rejected: Record<string, number>
}

export type VacationImportReport = {
  write: boolean
  unusedTabs: number
  unmatchedEmails: number
  eventsAppended: number
  daysMismatch: number
  requestsByStatus: Record<ImportedRequest['status'], number>
  tables: Record<TableName, TableReport>
}

const recordVersion = 2

const noonOf = (date: string) => `${date}T12:00:00.000Z`

export async function importVacations(deps: VacationImportDeps): Promise<VacationImportReport> {
  const parsed = parseVacationSheet(await deps.source.read(), deps.timeZone)
  const personByEmail = new Map(
    (await deps.people.listPeople()).map((person) => [person.workEmail.trim().toLowerCase(), person.id]),
  )
  const unmatched = new Set<string>()
  const match = (address: string | null): string | null => {
    if (!address) return null
    const personId = personByEmail.get(address)
    if (!personId) unmatched.add(address)
    return personId ?? null
  }
  const known = await deps.store.fingerprints(sourceName)
  const tables = Object.fromEntries(
    (Object.keys(parsed.layout) as TableName[]).map((table) => [
      table,
      {
        ...parsed.layout[table],
        unknownHeaders: parsed.layout[table].unknownHeaders.length,
        imported: 0,
        unchanged: 0,
        rejected: { ...parsed.rejected[table] },
      },
    ]),
  ) as Record<TableName, TableReport>
  const reject = (table: TableName, reason: string) => {
    tables[table].rejected[reason] = (tables[table].rejected[reason] ?? 0) + 1
  }
  const report: VacationImportReport = {
    write: deps.write,
    unusedTabs: parsed.unusedTabs.length,
    unmatchedEmails: 0,
    eventsAppended: 0,
    daysMismatch: 0,
    requestsByStatus: { pending: 0, approved: 0, declined: 0, cancelled: 0 },
    tables,
  }

  const apply = async (
    table: TableName,
    kind: ImportKind,
    recordId: string,
    record: unknown,
    save: () => Promise<void>,
  ): Promise<boolean> => {
    const fingerprint = deps.fingerprint(JSON.stringify([kind, recordVersion, record]))
    if (known.get(importKey(kind, recordId)) === fingerprint) {
      tables[table].unchanged++
      return false
    }
    tables[table].imported++
    if (!deps.write) return false
    await save()
    await deps.store.markImported(sourceName, kind, recordId, fingerprint)
    return true
  }

  for (const row of parsed.people) {
    const personId = match(row.email)
    if (!personId) {
      reject('people', 'unmatched_person')
      continue
    }
    const record = {
      personId,
      employer: row.employer,
      contractType: row.contractType,
      payrollCode: row.payrollCode,
      active: row.active,
    }
    await apply('people', 'person', personId, record, () => deps.store.savePerson(record))
  }

  const periodsByPerson = new Map<string, AccrualPeriodRecord[]>()
  for (const row of parsed.accrualPeriods) {
    const personId = match(row.email)
    if (!personId) {
      reject('accrualPeriods', 'unmatched_person')
      continue
    }
    const record: AccrualPeriodRecord = {
      id: stableId(sourceName, 'accrual_period', personId, row.startDate),
      personId,
      startDate: row.startDate,
      endDate: row.endDate,
      entitledDays: row.entitledDays,
      payrollTakenDays: row.payrollTakenDays,
      concessionDeadline: row.concessionDeadline,
      origin: row.origin,
      baseDate: row.baseDate,
    }
    periodsByPerson.set(personId, [...(periodsByPerson.get(personId) ?? []), record])
    await apply('accrualPeriods', 'accrual_period', record.id, record, () =>
      deps.store.saveAccrualPeriod(record),
    )
  }

  const periodOf = (personId: string, hint: SheetRequest['period']): string | null => {
    if (!hint) return null
    const periods = periodsByPerson.get(personId) ?? []
    if ('year' in hint) {
      const inYear = periods.filter((period) => Number(period.startDate.slice(0, 4)) === hint.year)
      return inYear.length === 1 ? (inYear[0]?.id ?? null) : null
    }
    const exact = periods.find((period) => period.startDate === hint.date)
    if (exact) return exact.id
    const containing = periods.filter(
      (period) => period.startDate <= hint.date && hint.date <= period.endDate,
    )
    return containing.length === 1 ? (containing[0]?.id ?? null) : null
  }

  for (const row of parsed.requests) {
    const personId = match(row.email)
    if (!personId) {
      reject('requests', 'unmatched_person')
      continue
    }
    const requestedAt = row.createdAt ?? noonOf(row.startDate)
    const record: ImportedRequest = {
      id: stableId(sourceName, 'request', row.key),
      personId,
      kind: 'vacation',
      status: row.status,
      startDate: row.startDate,
      endDate: row.endDate,
      requestedStartDate: row.startDate,
      requestedEndDate: row.endDate,
      requestedBy: personId,
      requestedAt,
      decidedBy: match(row.decidedByEmail),
      decidedAt: row.decidedAt,
      accrualPeriodId: periodOf(personId, row.period),
      leaderId: match(row.leaderEmail),
      sentToAccountant: row.sentToAccountant,
      sentToAccountantAt: row.sentToAccountantAt,
      note: row.note,
      leaderComment: row.leaderComment,
      soldDays: row.soldDays,
      paymentDate: row.paymentDate,
    }
    report.requestsByStatus[record.status]++
    if (row.days !== null && row.days !== calendarDays(record)) report.daysMismatch++
    const written = await apply('requests', 'request', record.id, record, () =>
      deps.store.saveRequest(record),
    )
    if (!written || record.status !== 'approved') continue
    await deps.timeline.appendEvent({
      id: record.id,
      personId,
      type: 'time_off_approved',
      occurredAt: record.decidedAt ?? requestedAt,
      source: 'time',
      tier: 'general',
      summary: approvalSummary(record),
      ref: `time:time-off:${record.id}`,
    })
    report.eventsAppended++
  }

  for (const row of parsed.holidays) {
    const record = { date: row.date, name: row.name }
    await apply('holidays', 'holiday', row.date, record, () => deps.store.saveHoliday(record))
  }

  const settings: SettingRecord[] = []
  const { payrollAdminEmails, defaultApproverEmail, minimumNoticeDays } = parsed.settings
  if (payrollAdminEmails) {
    const ids = payrollAdminEmails.map(match).filter((id): id is string => id !== null)
    settings.push({ name: 'payroll_admins', value: [...new Set(ids)].sort() })
  }
  if (defaultApproverEmail !== undefined) {
    settings.push({ name: 'default_approver', value: match(defaultApproverEmail) })
  }
  if (minimumNoticeDays !== undefined)
    settings.push({ name: 'minimum_notice_days', value: minimumNoticeDays })
  tables.settings.rows = settings.length
  for (const record of settings) {
    await apply('settings', 'setting', record.name, record, () => deps.store.saveSetting(record))
  }

  report.unmatchedEmails = unmatched.size
  return report
}
