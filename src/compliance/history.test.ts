import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Pool } from '../db/pool.js'
import { openTestDatabase, testDatabaseUrl } from '../db/test-database.js'
import { ComplianceStore } from './store.js'

describe.skipIf(!testDatabaseUrl)('discarding the cases opened before a day', () => {
  let pool: Pool
  let close: () => Promise<void>
  let store: ComplianceStore

  const insert = (id: string, key: string, openedOn: string, source: string) =>
    pool.query(
      `INSERT INTO compliance_cases (id, dedupe_key, opened_on, object_key, source) VALUES ($1, $2, $3, $4, $5)`,
      [id, key, openedOn, `cases/${id}`, source],
    )

  beforeAll(async () => {
    const db = await openTestDatabase()
    pool = db.pool
    close = db.close
    store = new ComplianceStore(pool)
    await insert('00000000-0000-4000-8000-000000000001', 'meeting-old', '2026-12-17', 'recorder')
    await insert('00000000-0000-4000-8000-000000000002', 'dm-old', '2026-10-01', 'slack_dm')
    await insert('00000000-0000-4000-8000-000000000003', 'at-cutoff', '2026-12-18', 'recorder')
    await insert('00000000-0000-4000-8000-000000000004', 'after', '2026-12-19', 'slack_dm')
  })

  afterAll(async () => {
    await close()
  })

  it('discards meeting and direct message cases before the day, once, and frees their keys', async () => {
    expect(await store.discardOpenedBefore('2026-12-18')).toBe(2)
    expect(await store.has('meeting-old')).toBe(false)
    expect(await store.has('dm-old')).toBe(false)
    expect(await store.has('at-cutoff')).toBe(true)
    expect(await store.has('after')).toBe(true)
    const discarded = await pool.query('SELECT id FROM compliance_cases WHERE discarded_at IS NOT NULL')
    expect(discarded.rowCount).toBe(2)
    expect(await store.discardOpenedBefore('2026-12-18')).toBe(0)
  })
})
