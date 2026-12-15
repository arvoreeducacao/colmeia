import type { TimeOff } from '../time-off/rules.js'

export type ImportKind = 'person' | 'accrual_period' | 'request' | 'holiday' | 'setting'

export type TimeOffPersonRecord = {
  personId: string
  employer: string | null
  contractType: string | null
  payrollCode: string | null
  active: boolean
}

export type AccrualPeriodRecord = {
  id: string
  personId: string
  startDate: string
  endDate: string
  entitledDays: number
  payrollTakenDays: number
  concessionDeadline: string | null
  origin: 'payroll' | 'calculated'
  baseDate: string | null
}

export type ImportedRequest = TimeOff & {
  accrualPeriodId: string | null
  leaderId: string | null
  sentToAccountant: boolean
  sentToAccountantAt: string | null
  note: string | null
  leaderComment: string | null
  soldDays: number | null
  paymentDate: string | null
}

export type HolidayRecord = { date: string; name: string | null }

export type SettingRecord =
  | { name: 'payroll_admins'; value: string[] }
  | { name: 'default_approver'; value: string | null }
  | { name: 'minimum_notice_days'; value: number | null }

export type VacationImportStore = {
  fingerprints(source: string): Promise<Map<string, string>>
  markImported(source: string, kind: ImportKind, recordId: string, fingerprint: string): Promise<void>
  savePerson(record: TimeOffPersonRecord): Promise<void>
  saveAccrualPeriod(record: AccrualPeriodRecord): Promise<void>
  saveRequest(record: ImportedRequest): Promise<void>
  saveHoliday(record: HolidayRecord): Promise<void>
  saveSetting(record: SettingRecord): Promise<void>
}

export const importKey = (kind: ImportKind, recordId: string) => `${kind}:${recordId}`

export class InMemoryVacationImportStore implements VacationImportStore {
  readonly people = new Map<string, TimeOffPersonRecord>()
  readonly accrualPeriods = new Map<string, AccrualPeriodRecord>()
  readonly requests = new Map<string, ImportedRequest>()
  readonly holidays = new Map<string, HolidayRecord>()
  readonly settings = new Map<string, SettingRecord>()
  readonly imported = new Map<string, Map<string, string>>()
  writes = 0

  async fingerprints(source: string): Promise<Map<string, string>> {
    return new Map(this.imported.get(source))
  }

  async markImported(source: string, kind: ImportKind, recordId: string, fingerprint: string): Promise<void> {
    const rows = this.imported.get(source) ?? new Map<string, string>()
    rows.set(importKey(kind, recordId), fingerprint)
    this.imported.set(source, rows)
  }

  async savePerson(record: TimeOffPersonRecord): Promise<void> {
    this.writes++
    this.people.set(record.personId, { ...record })
  }

  async saveAccrualPeriod(record: AccrualPeriodRecord): Promise<void> {
    this.writes++
    this.accrualPeriods.set(record.id, { ...record })
  }

  async saveRequest(record: ImportedRequest): Promise<void> {
    this.writes++
    this.requests.set(record.id, { ...record })
  }

  async saveHoliday(record: HolidayRecord): Promise<void> {
    this.writes++
    this.holidays.set(record.date, { ...record })
  }

  async saveSetting(record: SettingRecord): Promise<void> {
    this.writes++
    this.settings.set(record.name, { ...record } as SettingRecord)
  }
}
