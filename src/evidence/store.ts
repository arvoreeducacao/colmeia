import type { Pool } from '../db/pool.js'
import { type EvidenceSourceId, evidenceSources, type SourceChoice } from './model.js'

export const COMPANY_SCOPE = 'company'
export const leaderScope = (leaderId: string) => `leader:${leaderId}`

type Row = { scope: string; sources: string[]; updated_by: string | null; updated_at: Date }

const fromRow = (row: Row): SourceChoice => ({
  sources: evidenceSources.filter((source) => row.sources.includes(source)),
  updatedAt: row.updated_at.toISOString(),
  updatedBy: row.updated_by,
})

export class EvidenceSourcesStore {
  constructor(private readonly pool: Pool) {}

  async get(scopes: readonly string[]): Promise<Map<string, SourceChoice>> {
    if (scopes.length === 0) return new Map()
    const { rows } = await this.pool.query<Row>('SELECT * FROM evidence_sources WHERE scope = ANY($1)', [
      [...scopes],
    ])
    return new Map(rows.map((row) => [row.scope, fromRow(row)]))
  }

  async set(scope: string, sources: readonly EvidenceSourceId[], updatedBy: string): Promise<void> {
    await this.pool.query(
      `INSERT INTO evidence_sources (scope, sources, updated_by, updated_at) VALUES ($1, $2, $3, now())
       ON CONFLICT (scope) DO UPDATE SET sources = $2, updated_by = $3, updated_at = now()`,
      [scope, [...sources], updatedBy],
    )
  }

  async clear(scope: string): Promise<void> {
    await this.pool.query('DELETE FROM evidence_sources WHERE scope = $1', [scope])
  }
}
