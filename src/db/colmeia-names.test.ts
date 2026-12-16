import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { migrationsDir } from './migrate.js'
import type { Pool } from './pool.js'
import { openTestDatabase, testDatabaseUrl } from './test-database.js'

const rename = readFileSync(join(migrationsDir, '0020_colmeia_names.sql'), 'utf8')

describe.skipIf(!testDatabaseUrl)('the migration that renames Enxame to Colmeia', () => {
  let pool: Pool
  let close: () => Promise<void>

  beforeAll(async () => {
    ;({ pool, close } = await openTestDatabase())
  })

  afterAll(async () => {
    await close()
  })

  it('moves the hidden checks and the starting tag of saved coding challenges to the new name', async () => {
    const id = randomUUID()
    await pool.query(
      `INSERT INTO recruiting_coding_challenges
        (id, title, brief, starter_files, setup_command, hidden_files, checks, rubric, model)
       VALUES ($1, 'Orders', 'Fix the orders', '[]', $2, $3, $4, 'rubric', 'model')`,
      [
        id,
        'cp -r .enxame-checks/fixtures data',
        JSON.stringify([{ path: '.enxame-checks/test_orders.py', content: 'from .enxame-checks import x' }]),
        JSON.stringify([
          { name: 'Hidden tests', command: 'pnpm vitest run .enxame-checks' },
          { name: 'Data intact', command: 'git diff --exit-code enxame-start -- data' },
        ]),
      ],
    )
    await pool.query(rename)
    const { rows } = await pool.query(
      'SELECT setup_command, hidden_files, checks FROM recruiting_coding_challenges WHERE id = $1',
      [id],
    )
    expect(rows[0]).toEqual({
      setup_command: 'cp -r .colmeia-checks/fixtures data',
      hidden_files: [{ path: '.colmeia-checks/test_orders.py', content: 'from .colmeia-checks import x' }],
      checks: [
        { name: 'Hidden tests', command: 'pnpm vitest run .colmeia-checks' },
        { name: 'Data intact', command: 'git diff --exit-code colmeia-start -- data' },
      ],
    })
  })
})
