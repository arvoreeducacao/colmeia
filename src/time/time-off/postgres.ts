import type { Pool } from '../../db/pool.js'
import type { TimeOffRepository } from './repository.js'
import type { AccrualPeriod, TimeOff } from './rules.js'

type TimeOffRow = {
  id: string
  person_id: string
  kind: TimeOff['kind']
  status: TimeOff['status']
  start_date: string
  end_date: string
  requested_start_date: string
  requested_end_date: string
  requested_by: string
  requested_at: Date
  decided_by: string | null
  decided_at: Date | null
  sell_days: boolean | null
  thirteenth_advance: boolean | null
  accrual_period_id: string | null
  sold_days: number | null
}

type AccrualRow = {
  id: string
  person_id: string
  start_date: string
  end_date: string
  entitled_days: string
  payroll_taken_days: string
  concession_deadline: string | null
  base_date: string | null
  origin: 'payroll' | 'calculated'
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const toTimeOff = (row: TimeOffRow): TimeOff => ({
  id: row.id,
  personId: row.person_id,
  kind: row.kind,
  status: row.status,
  startDate: row.start_date,
  endDate: row.end_date,
  requestedStartDate: row.requested_start_date,
  requestedEndDate: row.requested_end_date,
  requestedBy: row.requested_by,
  requestedAt: row.requested_at.toISOString(),
  decidedBy: row.decided_by,
  decidedAt: row.decided_at?.toISOString() ?? null,
  sellDays: row.sell_days,
  thirteenthAdvance: row.thirteenth_advance,
  accrualPeriodId: row.accrual_period_id,
  soldDays: row.sold_days,
})

export function createPostgresTimeOffRepository(pool: Pool): TimeOffRepository {
  return {
    async save(item) {
      await pool.query(
        `INSERT INTO time_off_requests (id, person_id, kind, status, start_date, end_date, requested_start_date,
           requested_end_date, requested_by, requested_at, decided_by, decided_at, sell_days, thirteenth_advance,
           accrual_period_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
         ON CONFLICT (id) DO UPDATE
         SET person_id = EXCLUDED.person_id, kind = EXCLUDED.kind, status = EXCLUDED.status,
             start_date = EXCLUDED.start_date, end_date = EXCLUDED.end_date,
             requested_start_date = EXCLUDED.requested_start_date,
             requested_end_date = EXCLUDED.requested_end_date, requested_by = EXCLUDED.requested_by,
             requested_at = EXCLUDED.requested_at, decided_by = EXCLUDED.decided_by,
             decided_at = EXCLUDED.decided_at, sell_days = EXCLUDED.sell_days,
             thirteenth_advance = EXCLUDED.thirteenth_advance,
             accrual_period_id = COALESCE(EXCLUDED.accrual_period_id, time_off_requests.accrual_period_id)`,
        [
          item.id,
          item.personId,
          item.kind,
          item.status,
          item.startDate,
          item.endDate,
          item.requestedStartDate,
          item.requestedEndDate,
          item.requestedBy,
          item.requestedAt,
          item.decidedBy,
          item.decidedAt,
          item.sellDays ?? null,
          item.thirteenthAdvance ?? null,
          item.accrualPeriodId ?? null,
        ],
      )
    },

    async get(id) {
      if (!uuidPattern.test(id)) return undefined
      const { rows } = await pool.query<TimeOffRow>('SELECT * FROM time_off_requests WHERE id = $1', [id])
      return rows[0] ? toTimeOff(rows[0]) : undefined
    },

    async listForPeople(personIds) {
      const ids = personIds.filter((id) => uuidPattern.test(id))
      if (ids.length === 0) return []
      const { rows } = await pool.query<TimeOffRow>(
        'SELECT * FROM time_off_requests WHERE person_id = ANY($1::uuid[]) ORDER BY start_date, requested_at',
        [ids],
      )
      return rows.map(toTimeOff)
    },

    async listApprovedBetween(from, to) {
      const { rows } = await pool.query<TimeOffRow>(
        `SELECT * FROM time_off_requests
         WHERE status = 'approved' AND start_date <= $2 AND end_date >= $1
         ORDER BY start_date, requested_at`,
        [from, to],
      )
      return rows.map(toTimeOff)
    },

    async listAccrualPeriods(personIds) {
      const ids = personIds.filter((id) => uuidPattern.test(id))
      if (ids.length === 0) return []
      const { rows } = await pool.query<AccrualRow>(
        `SELECT id, person_id, start_date, end_date, entitled_days, payroll_taken_days, concession_deadline, base_date, origin
         FROM time_off_accrual_periods WHERE person_id = ANY($1::uuid[]) ORDER BY start_date`,
        [ids],
      )
      return rows.map(
        (row): AccrualPeriod => ({
          id: row.id,
          personId: row.person_id,
          startDate: row.start_date,
          endDate: row.end_date,
          entitledDays: Number(row.entitled_days),
          payrollTakenDays: Number(row.payroll_taken_days),
          concessionDeadline: row.concession_deadline,
          baseDate: row.base_date,
          origin: row.origin,
        }),
      )
    },

    async listContractTypes(personIds) {
      const ids = personIds.filter((id) => uuidPattern.test(id))
      if (ids.length === 0) return new Map()
      const { rows } = await pool.query<{ person_id: string; contract_type: string | null }>(
        'SELECT person_id, contract_type FROM time_off_people WHERE person_id = ANY($1::uuid[])',
        [ids],
      )
      return new Map(rows.map((row) => [row.person_id, row.contract_type]))
    },

    async listUnsentToPayroll() {
      const { rows } = await pool.query<TimeOffRow>(
        `SELECT * FROM time_off_requests
         WHERE status = 'approved' AND sent_to_payroll_at IS NULL
           AND NOT EXISTS (
             SELECT 1 FROM time_off_import_rows imported
             WHERE imported.kind = 'request' AND imported.record_id = time_off_requests.id::text
           )
         ORDER BY start_date, requested_at`,
      )
      return rows.map(toTimeOff)
    },

    async markSentToPayroll(ids, by, at) {
      const valid = ids.filter((id) => uuidPattern.test(id))
      if (valid.length === 0) return 0
      const { rowCount } = await pool.query(
        `UPDATE time_off_requests SET sent_to_payroll_at = $3, sent_to_payroll_by = $2
         WHERE id = ANY($1::uuid[]) AND status = 'approved' AND sent_to_payroll_at IS NULL`,
        [valid, by, at],
      )
      return rowCount ?? 0
    },

    async listSentToPayroll(since) {
      const { rows } = await pool.query<
        TimeOffRow & { sent_to_payroll_at: Date; sent_to_payroll_by: string | null }
      >(
        `SELECT * FROM time_off_requests
         WHERE sent_to_payroll_at >= $1
         ORDER BY sent_to_payroll_at DESC, start_date, requested_at`,
        [since],
      )
      return rows.map((row) => ({
        timeOff: toTimeOff(row),
        sentAt: row.sent_to_payroll_at.toISOString(),
        sentBy: row.sent_to_payroll_by,
      }))
    },

    async getTeamMinimum(teamId) {
      if (!uuidPattern.test(teamId)) return null
      const { rows } = await pool.query<{ minimum: number }>(
        'SELECT minimum FROM time_off_team_minimums WHERE team_id = $1',
        [teamId],
      )
      return rows[0]?.minimum ?? null
    },

    async setTeamMinimum(teamId, minimum) {
      if (minimum === null) {
        await pool.query('DELETE FROM time_off_team_minimums WHERE team_id = $1', [teamId])
        return
      }
      await pool.query(
        `INSERT INTO time_off_team_minimums (team_id, minimum) VALUES ($1, $2)
         ON CONFLICT (team_id) DO UPDATE SET minimum = EXCLUDED.minimum`,
        [teamId, minimum],
      )
    },

    async listHolidays() {
      const { rows } = await pool.query<{ date: string }>('SELECT date FROM time_off_holidays ORDER BY date')
      return rows.map((row) => row.date)
    },
  }
}
