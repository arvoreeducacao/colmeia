import { randomUUID } from 'node:crypto'
import type { Pool } from '../db/pool.js'

export type FindingKind = 'meeting' | 'direct'

export type NewConductFinding = {
  dedupeKey: string
  caseId: string
  speakerPersonId: string
  kind: FindingKind
  heldAt: string
  atSecond: number | null
  link: string | null
}

export type ConductFindingRef = {
  id: string
  caseId: string
  speakerPersonId: string
  kind: FindingKind
  heldAt: string
  atSecond: number | null
  link: string | null
}

type Queryable = { query(text: string, values?: unknown[]): Promise<{ rowCount: number | null }> }

export async function insertConductFindings(
  db: Queryable,
  findings: readonly NewConductFinding[],
): Promise<number> {
  let inserted = 0
  for (const finding of findings) {
    const result = await db.query(
      `INSERT INTO conduct_findings (id, dedupe_key, case_id, speaker_person_id, kind, held_at, at_second, link)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (dedupe_key) DO NOTHING`,
      [
        randomUUID(),
        finding.dedupeKey,
        finding.caseId,
        finding.speakerPersonId,
        finding.kind,
        finding.heldAt,
        finding.atSecond,
        finding.link,
      ],
    )
    inserted += result.rowCount ?? 0
  }
  return inserted
}

export class ConductFindingStore {
  constructor(private readonly pool: Pool) {}

  save(findings: readonly NewConductFinding[]): Promise<number> {
    return insertConductFindings(this.pool, findings)
  }

  async about(
    personIds: readonly string[],
    options: { since: Date; excludedIndex: string },
  ): Promise<ConductFindingRef[]> {
    if (personIds.length === 0) return []
    const { rows } = await this.pool.query<{
      id: string
      case_id: string
      speaker_person_id: string
      kind: FindingKind
      held_at: Date
      at_second: number | null
      link: string | null
    }>(
      `SELECT f.id, f.case_id, f.speaker_person_id, f.kind, f.held_at, f.at_second, f.link
       FROM conduct_findings f JOIN compliance_cases c ON c.id = f.case_id
       WHERE f.speaker_person_id = ANY($1::uuid[]) AND f.held_at >= $2
         AND c.discarded_at IS NULL AND c.findings_ciphertext IS NOT NULL
         AND NOT (c.participants_index @> ARRAY[$3]::text[])
       ORDER BY f.held_at DESC, f.id`,
      [[...personIds], options.since.toISOString(), options.excludedIndex],
    )
    return rows.map((row) => ({
      id: row.id,
      caseId: row.case_id,
      speakerPersonId: row.speaker_person_id,
      kind: row.kind,
      heldAt: row.held_at.toISOString(),
      atSecond: row.at_second,
      link: row.link,
    }))
  }
}
