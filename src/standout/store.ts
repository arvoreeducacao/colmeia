import type { Pool } from '../db/pool.js'
import { defaultSettings, type SettingsInput, type StandoutAnswer } from './model.js'

export type SettingsRow = SettingsInput & {
  version: number
  changedBy: string | null
  changedAt: string | null
}

export type ReadingRow = {
  personId: string
  stamp: string
  evidenceHash: string
  standing: boolean
  enoughRecords: boolean
  content: string | null
  readAt: string
  answer: StandoutAnswer | null
  answeredBy: string | null
  answeredAt: string | null
}

type ReadingDb = {
  person_id: string
  stamp: string
  evidence_hash: string
  standing: boolean
  enough_records: boolean
  content: string | null
  read_at: Date
  answer: StandoutAnswer | null
  answered_by: string | null
  answered_at: Date | null
}

const readingFromRow = (row: ReadingDb): ReadingRow => ({
  personId: row.person_id,
  stamp: row.stamp,
  evidenceHash: row.evidence_hash,
  standing: row.standing,
  enoughRecords: row.enough_records,
  content: row.content,
  readAt: row.read_at.toISOString(),
  answer: row.answer,
  answeredBy: row.answered_by,
  answeredAt: row.answered_at?.toISOString() ?? null,
})

export class StandoutStore {
  constructor(private readonly pool: Pool) {}

  async settings(): Promise<SettingsRow> {
    const { rows } = await this.pool.query<{
      enabled: boolean
      criteria: SettingsInput['criteria']
      minimum: number
      version: number
      changed_by: string | null
      changed_at: Date
    }>('SELECT * FROM standout_settings')
    const row = rows[0]
    if (!row) return { ...defaultSettings, version: 0, changedBy: null, changedAt: null }
    return {
      enabled: row.enabled,
      criteria: row.criteria,
      minimum: row.minimum,
      version: row.version,
      changedBy: row.changed_by,
      changedAt: row.changed_at.toISOString(),
    }
  }

  async saveSettings(input: SettingsInput, changedBy: string): Promise<void> {
    await this.pool.query(
      `INSERT INTO standout_settings (enabled, criteria, minimum, changed_by) VALUES ($1, $2, $3, $4)
       ON CONFLICT (id) DO UPDATE SET enabled = EXCLUDED.enabled, criteria = EXCLUDED.criteria,
         minimum = EXCLUDED.minimum, changed_by = EXCLUDED.changed_by, changed_at = now(),
         version = standout_settings.version + CASE
           WHEN standout_settings.criteria = EXCLUDED.criteria AND standout_settings.minimum = EXCLUDED.minimum
           THEN 0 ELSE 1 END`,
      [input.enabled, JSON.stringify(input.criteria), input.minimum, changedBy],
    )
  }

  async stamps(): Promise<Map<string, Pick<ReadingRow, 'stamp' | 'evidenceHash' | 'readAt'>>> {
    const { rows } = await this.pool.query<ReadingDb>(
      'SELECT person_id, stamp, evidence_hash, read_at FROM standout_readings',
    )
    return new Map(
      rows.map((row) => [
        row.person_id,
        { stamp: row.stamp, evidenceHash: row.evidence_hash, readAt: row.read_at.toISOString() },
      ]),
    )
  }

  async reading(personId: string): Promise<ReadingRow | undefined> {
    const { rows } = await this.pool.query<ReadingDb>(
      'SELECT * FROM standout_readings WHERE person_id = $1',
      [personId],
    )
    return rows[0] ? readingFromRow(rows[0]) : undefined
  }

  async save(
    reading: Pick<ReadingRow, 'personId' | 'stamp' | 'evidenceHash' | 'enoughRecords' | 'content' | 'readAt'>,
  ): Promise<void> {
    await this.pool.query(
      `INSERT INTO standout_readings (person_id, stamp, evidence_hash, standing, content, read_at, enough_records)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (person_id) DO UPDATE SET stamp = EXCLUDED.stamp, evidence_hash = EXCLUDED.evidence_hash,
         standing = EXCLUDED.standing, content = EXCLUDED.content, read_at = EXCLUDED.read_at,
         enough_records = EXCLUDED.enough_records,
         answer = NULL, answered_by = NULL, answered_at = NULL`,
      [
        reading.personId,
        reading.stamp,
        reading.evidenceHash,
        reading.content !== null,
        reading.content,
        reading.readAt,
        reading.enoughRecords,
      ],
    )
  }

  async touch(personId: string, stamp: string, readAt: string): Promise<void> {
    await this.pool.query('UPDATE standout_readings SET stamp = $2, read_at = $3 WHERE person_id = $1', [
      personId,
      stamp,
      readAt,
    ])
  }

  async waiting(): Promise<{ personId: string; readAt: string }[]> {
    const { rows } = await this.pool.query<Pick<ReadingDb, 'person_id' | 'read_at'>>(
      `SELECT person_id, read_at FROM standout_readings WHERE standing AND answer IS NULL
       ORDER BY read_at DESC, person_id`,
    )
    return rows.map((row) => ({ personId: row.person_id, readAt: row.read_at.toISOString() }))
  }

  async answer(personId: string, answer: StandoutAnswer | null, answeredBy: string): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      `UPDATE standout_readings SET answer = $2, answered_by = CASE WHEN $2::text IS NULL THEN NULL ELSE $3::uuid END,
         answered_at = CASE WHEN $2::text IS NULL THEN NULL ELSE now() END
       WHERE person_id = $1 AND standing`,
      [personId, answer, answeredBy],
    )
    return (rowCount ?? 0) > 0
  }

  async forget(personIds: readonly string[]): Promise<void> {
    if (personIds.length === 0) return
    await this.pool.query('DELETE FROM standout_readings WHERE person_id = ANY($1::uuid[])', [[...personIds]])
  }
}
