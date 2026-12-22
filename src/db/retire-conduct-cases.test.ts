import { randomUUID } from 'node:crypto'
import { copyFileSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { migrate, migrationsDir } from './migrate.js'
import { createPool, type Pool } from './pool.js'
import { testDatabaseUrl } from './test-database.js'

const migration = '0077_retire_conduct_cases.sql'
const retired = ['compliance_audio', 'compliance_cases', 'conduct_findings']

describe.skipIf(!testDatabaseUrl)('retiring the conduct case tables', () => {
  let admin: Pool
  let pool: Pool
  let schema: string
  let before: string

  const copyMigrations = (keep: (file: string) => boolean) => {
    for (const file of readdirSync(migrationsDir).filter(keep))
      copyFileSync(join(migrationsDir, file), join(before, file))
  }

  const remaining = async () =>
    (
      await pool.query<{ name: string }>(
        'SELECT table_name AS name FROM information_schema.tables WHERE table_schema = $1 AND table_name = ANY($2::text[]) ORDER BY 1',
        [schema, retired],
      )
    ).rows.map((row) => row.name)

  beforeEach(async () => {
    schema = `test_${randomUUID().replaceAll('-', '')}`
    before = mkdtempSync(join(tmpdir(), 'migrations-'))
    admin = createPool(testDatabaseUrl as string)
    await admin.query(`CREATE SCHEMA ${schema}`)
    pool = createPool(testDatabaseUrl as string, { searchPath: schema })
    copyMigrations((file) => file.endsWith('.sql') && file < migration)
    await migrate(pool, before)
    copyMigrations((file) => file === migration)
  })

  afterEach(async () => {
    await pool.end()
    await admin.query(`DROP SCHEMA ${schema} CASCADE`)
    await admin.end()
    rmSync(before, { recursive: true })
  })

  it('drops the empty tables and keeps the reports, their envelopes and the channel key', async () => {
    const report = randomUUID()
    const author = randomUUID()
    await pool.query(
      `INSERT INTO people (id, name, work_email, status, start_date) VALUES ($1, 'Rita', 'rita@example.com', 'active', '2027-01-04')`,
      [author],
    )
    await pool.query(
      `INSERT INTO listening_envelopes (subject_kind, subject_id, field, holder_kind, holder_id, wrapped_key)
       VALUES ('report', $1, 'content', 'recipient', $2, 'w'), ('channel', $2, 'private', 'recipient', $2, 'w')`,
      [report, randomUUID()],
    )
    await pool.query(
      `INSERT INTO listening_channel_key (id, public_key, ciphertext, created_by) VALUES ($1, 'p', 'c', $2)`,
      [randomUUID(), author],
    )
    expect(await remaining()).toEqual(retired)
    expect(await migrate(pool, before)).toEqual([migration])
    expect(await remaining()).toEqual([])
    expect((await pool.query('SELECT 1 FROM listening_envelopes')).rowCount).toBe(2)
    expect((await pool.query('SELECT 1 FROM listening_channel_key')).rowCount).toBe(1)
  })

  it('stops and changes nothing when a case is left', async () => {
    await pool.query(
      `INSERT INTO compliance_cases (id, dedupe_key, opened_on, object_key) VALUES ($1, 'k', '2027-03-05', 'o')`,
      [randomUUID()],
    )
    await expect(migrate(pool, before)).rejects.toThrow('the conduct case tables are not empty')
    expect(await remaining()).toEqual(retired)
    expect((await pool.query('SELECT 1 FROM compliance_cases')).rowCount).toBe(1)
  })
})
