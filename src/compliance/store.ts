import type { Pool } from '../db/pool.js'

export class ComplianceStore {
  constructor(private readonly pool: Pool) {}

  async has(dedupeKey: string): Promise<boolean> {
    const result = await this.pool.query('SELECT 1 FROM compliance_cases WHERE dedupe_key = $1', [dedupeKey])
    return (result.rowCount ?? 0) > 0
  }

  async record(row: { id: string; dedupeKey: string; openedOn: string; objectKey: string }): Promise<void> {
    await this.pool.query(
      `INSERT INTO compliance_cases (id, dedupe_key, opened_on, object_key) VALUES ($1, $2, $3, $4)
       ON CONFLICT (dedupe_key) DO NOTHING`,
      [row.id, row.dedupeKey, row.openedOn, row.objectKey],
    )
  }
}
