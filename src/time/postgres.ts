import type { Pool } from '../db/pool.js'
import type { Reader } from '../security/audit.js'
import { envelopeKeyId, type FieldVault, type SealedRef } from '../security/vault.js'
import type { Punch } from './clock.js'
import type { Leave, StoredLeave, TimeClockRepository } from './repository.js'

export const punchField = 'time_punch'
export const leaveReasonField = 'leave_reason'

const batchSize = 500

type PunchRow = {
  id: string
  person_id: string
  source: string
  external_id: string
  sealed_at: Buffer
  channel: Punch['channel']
  record_number: string | null
}

type LeaveRow = {
  id: string
  person_id: string
  start_date: string
  end_date: string | null
  source: string
  external_id: string
}

export const punchRef = (personId: string, punchId: string): SealedRef => ({
  subject: { kind: 'person', id: personId },
  field: punchField,
  tier: 'personal',
  scope: punchId,
})

const leaveReasonRef = (leave: Leave): SealedRef => ({
  subject: { kind: 'person', id: leave.personId },
  field: leaveReasonField,
  tier: 'health',
  scope: leave.id,
})

export const monthOfInstant = (instant: string) => new Date(instant).toISOString().slice(0, 7)

export function monthsBetween(fromInstant: string, toInstant: string): string[] {
  const from = new Date(fromInstant)
  const to = new Date(toInstant)
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from > to) return []
  const months: string[] = []
  let year = from.getUTCFullYear()
  let month = from.getUTCMonth()
  while (year < to.getUTCFullYear() || (year === to.getUTCFullYear() && month <= to.getUTCMonth())) {
    months.push(`${year}-${String(month + 1).padStart(2, '0')}`)
    month++
    if (month === 12) {
      month = 0
      year++
    }
  }
  return months
}

const toLeave = (row: LeaveRow): StoredLeave => ({
  id: row.id,
  personId: row.person_id,
  startDate: row.start_date,
  endDate: row.end_date,
  source: row.source,
  externalId: row.external_id,
})

export function createPostgresTimeClockRepository(pool: Pool, vault: FieldVault): TimeClockRepository {
  return {
    async savePunches(punches) {
      for (let start = 0; start < punches.length; start += batchSize) {
        const batch = punches.slice(start, start + batchSize)
        const sealed = await Promise.all(
          batch.map((punch) => vault.sealBytes(punchRef(punch.personId, punch.id), punch.at)),
        )
        await pool.query(
          `INSERT INTO time_punches (id, person_id, source, external_id, month, key_id, sealed_at)
           SELECT * FROM unnest($1::uuid[], $2::uuid[], $3::text[], $4::text[], $5::text[], $6::text[], $7::bytea[])
           ON CONFLICT (source, external_id) DO UPDATE
           SET id = EXCLUDED.id, person_id = EXCLUDED.person_id, month = EXCLUDED.month,
               key_id = EXCLUDED.key_id, sealed_at = EXCLUDED.sealed_at`,
          [
            batch.map((punch) => punch.id),
            batch.map((punch) => punch.personId),
            batch.map((punch) => punch.source),
            batch.map((punch) => punch.externalId),
            batch.map((punch) => monthOfInstant(punch.at)),
            sealed.map((value) => envelopeKeyId(value)),
            sealed,
          ],
        )
      }
    },

    async removePunches(source, externalIds) {
      if (externalIds.length === 0) return 0
      const result = await pool.query(
        'DELETE FROM time_punches WHERE source = $1 AND external_id = ANY($2::text[])',
        [source, [...externalIds]],
      )
      return result.rowCount ?? 0
    },

    async listPunches(reader: Reader, personId, fromInstant, toInstant) {
      const months = monthsBetween(fromInstant, toInstant)
      if (months.length === 0) return []
      const { rows } = await pool.query<PunchRow>(
        `SELECT id, person_id, source, external_id, sealed_at, channel, record_number FROM time_punches
         WHERE person_id = $1 AND month = ANY($2::text[])`,
        [personId, months],
      )
      const instants = await vault.read(
        reader,
        rows.map((row) => ({ ...punchRef(row.person_id, row.id), sealed: row.sealed_at })),
      )
      const from = Date.parse(fromInstant)
      const to = Date.parse(toInstant)
      const punches: Punch[] = []
      rows.forEach((row, index) => {
        const at = instants[index]
        if (!at) return
        const time = Date.parse(at)
        if (time < from || time > to) return
        punches.push({
          id: row.id,
          personId: row.person_id,
          at,
          source: row.source,
          externalId: row.external_id,
          recordNumber: row.record_number === null ? null : Number(row.record_number),
          channel: row.channel,
        })
      })
      return punches.sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
    },

    async saveLeave(leave) {
      const sealed = leave.reason === null ? null : await vault.sealBytes(leaveReasonRef(leave), leave.reason)
      await pool.query(
        `INSERT INTO time_leaves (id, person_id, start_date, end_date, key_id, sealed_reason, source, external_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (source, external_id) DO UPDATE
         SET id = EXCLUDED.id, person_id = EXCLUDED.person_id, start_date = EXCLUDED.start_date,
             end_date = EXCLUDED.end_date, key_id = EXCLUDED.key_id, sealed_reason = EXCLUDED.sealed_reason`,
        [
          leave.id,
          leave.personId,
          leave.startDate,
          leave.endDate,
          sealed ? envelopeKeyId(sealed) : null,
          sealed,
          leave.source,
          leave.externalId,
        ],
      )
    },

    async listLeaves(personId) {
      const { rows } = await pool.query<LeaveRow>(
        `SELECT id, person_id, start_date, end_date, source, external_id FROM time_leaves
         WHERE person_id = $1 ORDER BY start_date`,
        [personId],
      )
      return rows.map(toLeave)
    },

    async getCursor(name) {
      const { rows } = await pool.query<{ value: string }>(
        'SELECT value FROM time_sync_cursors WHERE name = $1',
        [name],
      )
      return rows[0]?.value
    },

    async setCursor(name, value) {
      await pool.query(
        `INSERT INTO time_sync_cursors (name, value) VALUES ($1, $2)
         ON CONFLICT (name) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
        [name, value],
      )
    },
  }
}
