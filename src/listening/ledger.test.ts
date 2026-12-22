import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Pool } from '../db/pool.js'
import { openTestDatabase, testDatabaseUrl } from '../db/test-database.js'
import { ListeningStore } from './store.js'

const report = '00000000-0000-4000-8000-000000000003'

describe.skipIf(!testDatabaseUrl)('the ledger of reports', () => {
  let pool: Pool
  let close: () => Promise<void>

  beforeAll(async () => {
    const db = await openTestDatabase()
    pool = db.pool
    close = db.close
    await pool.query(
      `INSERT INTO listening_reports (id, protocol, access_hash, channel, identified, content, received_on)
       VALUES ($1, 'P-1', 'h', 'web', false, 'e2e1.y', '2026-12-18')`,
      [report],
    )
  })

  afterAll(async () => {
    await close()
  })

  it('lists reports by id, channel, status, day and message counts only', async () => {
    expect(await new ListeningStore(pool).ledger()).toEqual([
      { id: report, channel: 'web', status: 'received', receivedOn: '2026-12-18', messages: 0, replies: 0 },
    ])
  })
})
