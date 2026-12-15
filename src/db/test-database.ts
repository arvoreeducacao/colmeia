import { randomUUID } from 'node:crypto'
import { migrate } from './migrate.js'
import { createPool, type Pool } from './pool.js'

export const testDatabaseUrl = process.env.TEST_DATABASE_URL

export async function openTestDatabase(): Promise<{ pool: Pool; close: () => Promise<void> }> {
  if (!testDatabaseUrl) throw new Error('TEST_DATABASE_URL is not set')
  const schema = `test_${randomUUID().replaceAll('-', '')}`
  const admin = createPool(testDatabaseUrl)
  await admin.query(`CREATE SCHEMA ${schema}`)
  const pool = createPool(testDatabaseUrl, { searchPath: schema })
  await migrate(pool)
  return {
    pool,
    close: async () => {
      await pool.end()
      await admin.query(`DROP SCHEMA ${schema} CASCADE`)
      await admin.end()
    },
  }
}
