import type { Pool } from '../../db/pool.js'
import { envelopeKeyId, type FieldVault, type SealedRef } from '../../security/vault.js'
import { monthOfInstant, punchRef } from '../postgres.js'
import type { AdjustmentFilter, OwnClockRepository, PersonContract } from './repository.js'
import {
  type Adjustment,
  type ClockSettings,
  defaultClockSettings,
  type Employer,
  type MonthClosing,
  type OvertimePolicy,
  ownPunchSource,
  type PersonRule,
} from './types.js'

export const adjustmentField = 'time_clock_adjustment'

type SettingsRow = {
  starts_on: string | null
  contract_types: string[]
  without_contract: boolean
  weekday_minutes: number[]
  tolerance_minutes: number
  minimum_break_minutes: number
  overtime: OvertimePolicy
  employers: Employer[]
  software_registration: string | null
  updated_by: string | null
  updated_at: Date | null
}

type RuleRow = {
  person_id: string
  punches: boolean | null
  weekday_minutes: number[] | null
  updated_by: string
  updated_at: Date
}

type AdjustmentRow = {
  id: string
  person_id: string
  date: string
  kind: Adjustment['kind']
  status: Adjustment['status']
  sealed_details: Buffer
  requested_at: Date
  decided_by: string | null
  decided_at: Date | null
  punch_id: string | null
}

type ClosingRow = {
  month: string
  status: MonthClosing['status']
  closed_by: string
  closed_at: Date
  reopened_by: string | null
  reopened_at: Date | null
}

const adjustmentRef = (personId: string, id: string): SealedRef => ({
  subject: { kind: 'person', id: personId },
  field: adjustmentField,
  tier: 'personal',
  scope: id,
})

const iso = (value: Date | null) => (value ? value.toISOString() : null)

const toClosing = (row: ClosingRow): MonthClosing => ({
  month: row.month,
  status: row.status,
  closedBy: row.closed_by,
  closedAt: row.closed_at.toISOString(),
  reopenedBy: row.reopened_by,
  reopenedAt: iso(row.reopened_at),
})

const parseDetails = (value: string | null): { time: string | null; reason: string } => {
  const parsed = value ? (JSON.parse(value) as { time?: unknown; reason?: unknown }) : {}
  return {
    time: typeof parsed.time === 'string' ? parsed.time : null,
    reason: typeof parsed.reason === 'string' ? parsed.reason : '',
  }
}

export function createPostgresOwnClockRepository(pool: Pool, vault: FieldVault): OwnClockRepository {
  const openAdjustments = async (
    reader: Parameters<FieldVault['read']>[0],
    rows: AdjustmentRow[],
  ): Promise<Adjustment[]> => {
    const details = await vault.read(
      reader,
      rows.map((row) => ({ ...adjustmentRef(row.person_id, row.id), sealed: row.sealed_details })),
    )
    return rows.map((row, index) => ({
      id: row.id,
      personId: row.person_id,
      date: row.date,
      kind: row.kind,
      status: row.status,
      requestedAt: row.requested_at.toISOString(),
      decidedBy: row.decided_by,
      decidedAt: iso(row.decided_at),
      punchId: row.punch_id,
      ...parseDetails(details[index] ?? null),
    }))
  }

  return {
    async getSettings() {
      const { rows } = await pool.query<SettingsRow>(
        `SELECT to_char(starts_on, 'YYYY-MM-DD') AS starts_on, contract_types, without_contract, weekday_minutes,
                tolerance_minutes, minimum_break_minutes, overtime, employers, software_registration,
                updated_by, updated_at
         FROM time_clock_settings WHERE id`,
      )
      const row = rows[0]
      if (!row) return structuredClone(defaultClockSettings)
      return {
        startsOn: row.starts_on,
        contractTypes: row.contract_types,
        withoutContract: row.without_contract,
        weekdayMinutes: row.weekday_minutes,
        toleranceMinutes: row.tolerance_minutes,
        minimumBreakMinutes: row.minimum_break_minutes,
        overtime: row.overtime,
        employers: row.employers,
        softwareRegistration: row.software_registration,
        updatedBy: row.updated_by,
        updatedAt: iso(row.updated_at),
      }
    },

    async saveSettings(settings: ClockSettings) {
      await pool.query(
        `INSERT INTO time_clock_settings (id, starts_on, contract_types, without_contract, weekday_minutes,
           tolerance_minutes, minimum_break_minutes, overtime, employers, software_registration, updated_by, updated_at)
         VALUES (true, $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         ON CONFLICT (id) DO UPDATE SET starts_on = EXCLUDED.starts_on, contract_types = EXCLUDED.contract_types,
           without_contract = EXCLUDED.without_contract, weekday_minutes = EXCLUDED.weekday_minutes,
           tolerance_minutes = EXCLUDED.tolerance_minutes, minimum_break_minutes = EXCLUDED.minimum_break_minutes,
           overtime = EXCLUDED.overtime, employers = EXCLUDED.employers,
           software_registration = EXCLUDED.software_registration, updated_by = EXCLUDED.updated_by,
           updated_at = EXCLUDED.updated_at`,
        [
          settings.startsOn,
          settings.contractTypes,
          settings.withoutContract,
          settings.weekdayMinutes,
          settings.toleranceMinutes,
          settings.minimumBreakMinutes,
          settings.overtime,
          JSON.stringify(settings.employers),
          settings.softwareRegistration,
          settings.updatedBy,
          settings.updatedAt,
        ],
      )
    },

    async listRules() {
      const { rows } = await pool.query<RuleRow>(
        'SELECT person_id, punches, weekday_minutes, updated_by, updated_at FROM time_clock_people',
      )
      return rows.map(
        (row): PersonRule => ({
          personId: row.person_id,
          punches: row.punches,
          weekdayMinutes: row.weekday_minutes,
          updatedBy: row.updated_by,
          updatedAt: row.updated_at.toISOString(),
        }),
      )
    },

    async saveRule(rule) {
      if (rule.punches === null && rule.weekdayMinutes === null) {
        await pool.query('DELETE FROM time_clock_people WHERE person_id = $1', [rule.personId])
        return
      }
      await pool.query(
        `INSERT INTO time_clock_people (person_id, punches, weekday_minutes, updated_by, updated_at)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (person_id) DO UPDATE SET punches = EXCLUDED.punches,
           weekday_minutes = EXCLUDED.weekday_minutes, updated_by = EXCLUDED.updated_by,
           updated_at = EXCLUDED.updated_at`,
        [rule.personId, rule.punches, rule.weekdayMinutes, rule.updatedBy, rule.updatedAt],
      )
    },

    async listContracts() {
      const { rows } = await pool.query<{
        person_id: string
        contract_type: string | null
        employer: string | null
      }>('SELECT person_id, contract_type, employer FROM time_off_people WHERE active')
      return rows.map(
        (row): PersonContract => ({
          personId: row.person_id,
          contractType: row.contract_type,
          employer: row.employer,
        }),
      )
    },

    async recordPunch(input) {
      const sealed = await vault.sealBytes(punchRef(input.personId, input.id), input.at)
      const { rows } = await pool.query<{ record_number: string }>(
        `WITH next AS (SELECT nextval('time_clock_record_numbers') AS number)
         INSERT INTO time_punches (id, person_id, source, external_id, month, key_id, sealed_at, channel, record_number)
         SELECT $1, $2, $3, next.number::text, $4, $5, $6, $7, next.number FROM next
         RETURNING record_number`,
        [
          input.id,
          input.personId,
          ownPunchSource,
          monthOfInstant(input.at),
          envelopeKeyId(sealed),
          sealed,
          input.channel,
        ],
      )
      const number = rows[0]?.record_number
      if (number === undefined) throw new Error('the punch was not recorded')
      return { ...input, recordNumber: Number(number) }
    },

    async saveAdjustment(adjustment) {
      const sealed = await vault.sealBytes(
        adjustmentRef(adjustment.personId, adjustment.id),
        JSON.stringify({ time: adjustment.time, reason: adjustment.reason }),
      )
      await pool.query(
        `INSERT INTO time_clock_adjustments (id, person_id, date, kind, status, key_id, sealed_details,
           requested_at, decided_by, decided_at, punch_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [
          adjustment.id,
          adjustment.personId,
          adjustment.date,
          adjustment.kind,
          adjustment.status,
          envelopeKeyId(sealed),
          sealed,
          adjustment.requestedAt,
          adjustment.decidedBy,
          adjustment.decidedAt,
          adjustment.punchId,
        ],
      )
    },

    async updateAdjustment(adjustment) {
      const result = await pool.query(
        `UPDATE time_clock_adjustments SET status = $2, decided_by = $3, decided_at = $4, punch_id = $5
         WHERE id = $1`,
        [adjustment.id, adjustment.status, adjustment.decidedBy, adjustment.decidedAt, adjustment.punchId],
      )
      if (result.rowCount !== 1) throw new Error(`unknown adjustment ${adjustment.id}`)
    },

    async getAdjustment(reader, id) {
      const { rows } = await pool.query<AdjustmentRow>(
        `SELECT id, person_id, to_char(date, 'YYYY-MM-DD') AS date, kind, status, sealed_details, requested_at,
                decided_by, decided_at, punch_id
         FROM time_clock_adjustments WHERE id = $1`,
        [id],
      )
      return (await openAdjustments(reader, rows))[0]
    },

    async listAdjustments(reader, filter: AdjustmentFilter) {
      const { rows } = await pool.query<AdjustmentRow>(
        `SELECT id, person_id, to_char(date, 'YYYY-MM-DD') AS date, kind, status, sealed_details, requested_at,
                decided_by, decided_at, punch_id
         FROM time_clock_adjustments
         WHERE ($1::uuid[] IS NULL OR person_id = ANY($1::uuid[]))
           AND ($2::text IS NULL OR status = $2)
           AND ($3::date IS NULL OR date >= $3)
           AND ($4::date IS NULL OR date <= $4)
         ORDER BY date, requested_at`,
        [
          filter.personIds ? [...filter.personIds] : null,
          filter.status ?? null,
          filter.from ?? null,
          filter.to ?? null,
        ],
      )
      return openAdjustments(reader, rows)
    },

    async getClosing(month) {
      const { rows } = await pool.query<ClosingRow>(
        `SELECT month, status, closed_by, closed_at, reopened_by, reopened_at
         FROM time_clock_closings WHERE month = $1`,
        [month],
      )
      return rows[0] ? toClosing(rows[0]) : undefined
    },

    async saveClosing(closing) {
      await pool.query(
        `INSERT INTO time_clock_closings (month, status, closed_by, closed_at, reopened_by, reopened_at)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (month) DO UPDATE SET status = EXCLUDED.status, closed_by = EXCLUDED.closed_by,
           closed_at = EXCLUDED.closed_at, reopened_by = EXCLUDED.reopened_by, reopened_at = EXCLUDED.reopened_at`,
        [
          closing.month,
          closing.status,
          closing.closedBy,
          closing.closedAt,
          closing.reopenedBy,
          closing.reopenedAt,
        ],
      )
    },
  }
}
