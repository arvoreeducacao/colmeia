import type { Pool } from '../db/pool.js'
import { type EnvelopeRow, insertEnvelopes } from '../listening/e2e-store.js'

export type CaseRecord = {
  id: string
  openedOn: string
  source: string | null
  ciphertext: string | null
}

export const AI_CASES_DROPPED_BEFORE = '2026-12-18T22:00:00Z'

export type DroppedCases = {
  cases: { id: string; objectKey: string }[]
  findings: string[]
  audio: { id: string; objectKey: string }[]
  envelopes: number
}

export class ComplianceStore {
  constructor(private readonly pool: Pool) {}

  async has(dedupeKey: string): Promise<boolean> {
    const result = await this.pool.query('SELECT 1 FROM compliance_cases WHERE dedupe_key = $1', [dedupeKey])
    return (result.rowCount ?? 0) > 0
  }

  async record(
    row: {
      id: string
      dedupeKey: string
      openedOn: string
      objectKey: string
      source?: string | null
      ciphertext?: string | null
      findingsCiphertext?: string | null
      participantsIndex?: string[]
    },
    envelopes: readonly EnvelopeRow[] = [],
  ): Promise<void> {
    const client = await this.pool.connect()
    try {
      await client.query('BEGIN')
      const result = await client.query(
        `INSERT INTO compliance_cases
           (id, dedupe_key, opened_on, object_key, source, ciphertext, findings_ciphertext, participants_index)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (dedupe_key) DO NOTHING`,
        [
          row.id,
          row.dedupeKey,
          row.openedOn,
          row.objectKey,
          row.source ?? null,
          row.ciphertext ?? null,
          row.findingsCiphertext ?? null,
          row.participantsIndex ?? [],
        ],
      )
      if ((result.rowCount ?? 0) > 0) await insertEnvelopes(client, envelopes)
      await client.query('COMMIT')
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }
  }

  async list(excludedIndex: string): Promise<CaseRecord[]> {
    const { rows } = await this.pool.query<{
      id: string
      opened_on: string
      source: string | null
      ciphertext: string | null
    }>(
      `SELECT id, opened_on, source, ciphertext FROM compliance_cases
       WHERE ciphertext IS NOT NULL AND discarded_at IS NULL AND NOT (participants_index @> ARRAY[$1]::text[])
       ORDER BY opened_on DESC, created_at DESC, id`,
      [excludedIndex],
    )
    return rows.map((row) => ({ id: row.id, openedOn: row.opened_on, source: row.source, ciphertext: null }))
  }

  async open(id: string, excludedIndex: string): Promise<CaseRecord | undefined> {
    const { rows } = await this.pool.query<{
      id: string
      opened_on: string
      source: string | null
      ciphertext: string | null
    }>(
      `SELECT id, opened_on, source, ciphertext FROM compliance_cases
       WHERE id = $1 AND ciphertext IS NOT NULL AND discarded_at IS NULL AND NOT (participants_index @> ARRAY[$2]::text[])`,
      [id, excludedIndex],
    )
    const row = rows[0]
    return row
      ? { id: row.id, openedOn: row.opened_on, source: row.source, ciphertext: row.ciphertext }
      : undefined
  }

  async discard(dedupeKey: string): Promise<string | null> {
    const { rows } = await this.pool.query<{ id: string }>(
      `UPDATE compliance_cases SET discarded_at = now(), dedupe_key = dedupe_key || ':discarded:' || id::text
       WHERE dedupe_key = $1 AND discarded_at IS NULL RETURNING id`,
      [dedupeKey],
    )
    return rows[0]?.id ?? null
  }

  async findings(ids: readonly string[]): Promise<Map<string, string>> {
    if (ids.length === 0) return new Map()
    const { rows } = await this.pool.query<{ id: string; findings_ciphertext: string }>(
      `SELECT id, findings_ciphertext FROM compliance_cases
       WHERE id = ANY($1::uuid[]) AND findings_ciphertext IS NOT NULL AND discarded_at IS NULL`,
      [[...ids]],
    )
    return new Map(rows.map((row) => [row.id, row.findings_ciphertext]))
  }

  async discardOpenedBefore(day: string): Promise<number> {
    const result = await this.pool.query(
      `UPDATE compliance_cases SET discarded_at = now(), dedupe_key = dedupe_key || ':discarded:' || id::text
       WHERE discarded_at IS NULL AND opened_on < $1::date`,
      [day],
    )
    return result.rowCount ?? 0
  }

  async dropCreatedBefore(at: string): Promise<DroppedCases> {
    const client = await this.pool.connect()
    try {
      await client.query('BEGIN')
      const { rows: cases } = await client.query<{ id: string; object_key: string }>(
        'SELECT id, object_key FROM compliance_cases WHERE created_at < $1::timestamptz ORDER BY created_at, id FOR UPDATE',
        [at],
      )
      const ids = cases.map((row) => row.id)
      const { rows: findings } = await client.query<{ id: string }>(
        'SELECT id FROM conduct_findings WHERE case_id = ANY($1::uuid[]) ORDER BY id',
        [ids],
      )
      const { rows: audio } = await client.query<{ id: string; object_key: string }>(
        'SELECT id, object_key FROM compliance_audio WHERE case_id = ANY($1::uuid[]) ORDER BY id',
        [ids],
      )
      const envelopes = await client.query(
        `DELETE FROM listening_envelopes
         WHERE (subject_kind = 'case' AND subject_id = ANY($1::uuid[])) OR (subject_kind = 'audio' AND subject_id = ANY($2::uuid[]))`,
        [ids, audio.map((row) => row.id)],
      )
      await client.query('DELETE FROM compliance_cases WHERE id = ANY($1::uuid[])', [ids])
      await client.query('COMMIT')
      return {
        cases: cases.map((row) => ({ id: row.id, objectKey: row.object_key })),
        findings: findings.map((row) => row.id),
        audio: audio.map((row) => ({ id: row.id, objectKey: row.object_key })),
        envelopes: envelopes.rowCount ?? 0,
      }
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }
  }
}
