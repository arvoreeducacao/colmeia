import type { Pool } from '../../db/pool.js'
import type { Reader } from '../../security/audit.js'
import { envelopeKeyId, type FieldVault, type SealedRef } from '../../security/vault.js'
import type {
  AccrualPeriodRecord,
  ImportedRequest,
  ImportKind,
  SettingRecord,
  TimeOffPersonRecord,
  VacationImportStore,
} from './store.js'
import { importKey } from './store.js'

export const payrollCodeField = 'payroll_code'
export const requestNotesField = 'time_off_notes'
export const requestPayField = 'time_off_pay'
export const importFingerprintField = 'time_off_import'

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export type RequestNotes = { note: string | null; leaderComment: string | null }
export type RequestPay = { soldDays: number | null; paymentDate: string | null }

const payrollCodeRef = (personId: string): SealedRef => ({
  subject: { kind: 'person', id: personId },
  field: payrollCodeField,
  tier: 'personal',
})

const notesRef = (personId: string, requestId: string): SealedRef => ({
  subject: { kind: 'person', id: personId },
  field: requestNotesField,
  tier: 'personal',
  scope: requestId,
})

const payRef = (personId: string, requestId: string): SealedRef => ({
  subject: { kind: 'person', id: personId },
  field: requestPayField,
  tier: 'pay',
  scope: requestId,
})

const sealIf = async (vault: FieldVault, ref: SealedRef, value: object, present: boolean) => {
  if (!present) return { keyId: null, sealed: null }
  const sealed = await vault.sealBytes(ref, JSON.stringify(value))
  return { keyId: envelopeKeyId(sealed), sealed }
}

export function createVacationImportFingerprint(vault: FieldVault): (value: string) => string {
  return (value) => vault.index(importFingerprintField, value)
}

export type PostgresVacationImportStore = VacationImportStore & {
  readPayrollCode(reader: Reader, personId: string): Promise<string | null>
  readRequestNotes(reader: Reader, requestId: string): Promise<RequestNotes | null>
  readRequestPay(reader: Reader, requestId: string): Promise<RequestPay | null>
}

export function createPostgresVacationImportStore(
  pool: Pool,
  vault: FieldVault,
): PostgresVacationImportStore {
  const readSealed = async <T>(
    reader: Reader,
    sql: string,
    id: string,
    refOf: (row: { person_id: string; id: string }) => SealedRef,
  ): Promise<T | null> => {
    if (!uuidPattern.test(id)) return null
    const { rows } = await pool.query<{ person_id: string; id: string; sealed: Buffer | null }>(sql, [id])
    const row = rows[0]
    if (!row) return null
    const value = await vault.readOne(reader, { ...refOf(row), sealed: row.sealed })
    return value === null ? null : (JSON.parse(value) as T)
  }

  return {
    async fingerprints(source) {
      const { rows } = await pool.query<{ kind: ImportKind; record_id: string; fingerprint: string }>(
        'SELECT kind, record_id, fingerprint FROM time_off_import_rows WHERE source = $1',
        [source],
      )
      return new Map(rows.map((row) => [importKey(row.kind, row.record_id), row.fingerprint]))
    },

    async markImported(source, kind, recordId, fingerprint) {
      await pool.query(
        `INSERT INTO time_off_import_rows (source, kind, record_id, fingerprint) VALUES ($1, $2, $3, $4)
         ON CONFLICT (source, kind, record_id) DO UPDATE
         SET fingerprint = EXCLUDED.fingerprint, imported_at = now()`,
        [source, kind, recordId, fingerprint],
      )
    },

    async savePerson(record: TimeOffPersonRecord) {
      const sealed =
        record.payrollCode === null
          ? null
          : await vault.sealBytes(payrollCodeRef(record.personId), record.payrollCode)
      await pool.query(
        `INSERT INTO time_off_people (person_id, employer, contract_type, active, key_id, sealed_payroll_code)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (person_id) DO UPDATE
         SET employer = EXCLUDED.employer, contract_type = EXCLUDED.contract_type, active = EXCLUDED.active,
             key_id = EXCLUDED.key_id, sealed_payroll_code = EXCLUDED.sealed_payroll_code`,
        [
          record.personId,
          record.employer,
          record.contractType,
          record.active,
          sealed ? envelopeKeyId(sealed) : null,
          sealed,
        ],
      )
    },

    async saveAccrualPeriod(record: AccrualPeriodRecord) {
      await pool.query(
        `INSERT INTO time_off_accrual_periods (id, person_id, start_date, end_date, entitled_days, payroll_taken_days,
           concession_deadline, origin, base_date)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (id) DO UPDATE
         SET person_id = EXCLUDED.person_id, start_date = EXCLUDED.start_date, end_date = EXCLUDED.end_date,
             entitled_days = EXCLUDED.entitled_days, payroll_taken_days = EXCLUDED.payroll_taken_days,
             concession_deadline = EXCLUDED.concession_deadline, origin = EXCLUDED.origin,
             base_date = EXCLUDED.base_date`,
        [
          record.id,
          record.personId,
          record.startDate,
          record.endDate,
          record.entitledDays,
          record.payrollTakenDays,
          record.concessionDeadline,
          record.origin,
          record.baseDate,
        ],
      )
    },

    async saveRequest(record: ImportedRequest) {
      const notes = await sealIf(
        vault,
        notesRef(record.personId, record.id),
        { note: record.note, leaderComment: record.leaderComment } satisfies RequestNotes,
        record.note !== null || record.leaderComment !== null,
      )
      const pay = await sealIf(
        vault,
        payRef(record.personId, record.id),
        { soldDays: record.soldDays, paymentDate: record.paymentDate } satisfies RequestPay,
        record.soldDays !== null || record.paymentDate !== null,
      )
      await pool.query(
        `INSERT INTO time_off_requests (id, person_id, kind, status, start_date, end_date, requested_start_date,
           requested_end_date, requested_by, requested_at, decided_by, decided_at, accrual_period_id, leader_id,
           sent_to_accountant, sent_to_accountant_at, notes_key_id, sealed_notes, pay_key_id, sealed_pay, sold_days)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21)
         ON CONFLICT (id) DO UPDATE
         SET person_id = EXCLUDED.person_id, kind = EXCLUDED.kind, status = EXCLUDED.status,
             start_date = EXCLUDED.start_date, end_date = EXCLUDED.end_date,
             requested_start_date = EXCLUDED.requested_start_date, requested_end_date = EXCLUDED.requested_end_date,
             requested_by = EXCLUDED.requested_by, requested_at = EXCLUDED.requested_at,
             decided_by = EXCLUDED.decided_by, decided_at = EXCLUDED.decided_at,
             accrual_period_id = EXCLUDED.accrual_period_id, leader_id = EXCLUDED.leader_id,
             sent_to_accountant = EXCLUDED.sent_to_accountant, sent_to_accountant_at = EXCLUDED.sent_to_accountant_at,
             notes_key_id = EXCLUDED.notes_key_id, sealed_notes = EXCLUDED.sealed_notes,
             pay_key_id = EXCLUDED.pay_key_id, sealed_pay = EXCLUDED.sealed_pay, sold_days = EXCLUDED.sold_days`,
        [
          record.id,
          record.personId,
          record.kind,
          record.status,
          record.startDate,
          record.endDate,
          record.requestedStartDate,
          record.requestedEndDate,
          record.requestedBy,
          record.requestedAt,
          record.decidedBy,
          record.decidedAt,
          record.accrualPeriodId,
          record.leaderId,
          record.sentToAccountant,
          record.sentToAccountantAt,
          notes.keyId,
          notes.sealed,
          pay.keyId,
          pay.sealed,
          record.soldDays,
        ],
      )
    },

    async saveHoliday(record) {
      await pool.query(
        `INSERT INTO time_off_holidays (date, name) VALUES ($1, $2)
         ON CONFLICT (date) DO UPDATE SET name = EXCLUDED.name`,
        [record.date, record.name],
      )
    },

    async saveSetting(record: SettingRecord) {
      await pool.query(
        `INSERT INTO time_off_settings (name, value) VALUES ($1, $2::jsonb)
         ON CONFLICT (name) DO UPDATE SET value = EXCLUDED.value`,
        [record.name, JSON.stringify(record.value)],
      )
    },

    readPayrollCode: async (reader, personId) => {
      if (!uuidPattern.test(personId)) return null
      const { rows } = await pool.query<{ sealed: Buffer | null }>(
        'SELECT sealed_payroll_code AS sealed FROM time_off_people WHERE person_id = $1',
        [personId],
      )
      const row = rows[0]
      if (!row) return null
      return vault.readOne(reader, { ...payrollCodeRef(personId), sealed: row.sealed })
    },

    readRequestNotes: (reader, requestId) =>
      readSealed<RequestNotes>(
        reader,
        'SELECT person_id, id, sealed_notes AS sealed FROM time_off_requests WHERE id = $1',
        requestId,
        (row) => notesRef(row.person_id, row.id),
      ),

    readRequestPay: (reader, requestId) =>
      readSealed<RequestPay>(
        reader,
        'SELECT person_id, id, sealed_pay AS sealed FROM time_off_requests WHERE id = $1',
        requestId,
        (row) => payRef(row.person_id, row.id),
      ),
  }
}
