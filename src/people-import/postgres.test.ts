import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { CoreStore } from '../core/store.js'
import type { Pool } from '../db/pool.js'
import { openTestDatabase, testDatabaseUrl } from '../db/test-database.js'
import { createTestVault } from '../security/testing.js'
import { applyImportPlan } from './apply.js'
import { exampleExport } from './fixtures.js'
import { planTeamGuideImport, stableId } from './plan.js'
import { teamGuideExportSchema } from './teamguide.js'

const options = { today: '2026-12-16', allowedDomains: ['example.com'] }

describe.skipIf(!testDatabaseUrl)('TeamGuide import on PostgreSQL', () => {
  let pool: Pool
  let core: CoreStore
  let close: () => Promise<void>

  const run = async () => {
    const current = {
      people: await core.listPeople(),
      teams: await core.listTeams(),
      positions: await core.listPositions(),
    }
    const plan = planTeamGuideImport(teamGuideExportSchema.parse(exampleExport()), current, options)
    return { plan, written: await applyImportPlan(plan, current, core) }
  }

  beforeAll(async () => {
    const db = await openTestDatabase()
    pool = db.pool
    close = db.close
    core = new CoreStore(pool, await createTestVault(pool))
  })

  afterAll(async () => {
    await close()
  })

  it('stores the people base with its foreign keys and seals personal fields', async () => {
    const { plan, written } = await run()
    expect(written.eventsAppended).toBe(plan.events.length)
    const carla = stableId('teamguide', 'person', '3')
    const bruno = stableId('teamguide', 'person', '2')
    expect((await core.chainAbove(carla)).map((person) => person.name)).toEqual(['Bruno Alves', 'Ana Lima'])
    expect((await core.listTeams()).find((team) => team.name === 'Dados')?.leadId).toBe(bruno)
    const { rows } = await pool.query<{ field: string; tier: string; ciphertext: Buffer }>(
      'SELECT field, tier, ciphertext FROM person_fields WHERE person_id = $1 ORDER BY field',
      [carla],
    )
    expect(rows.map((row) => [row.field, row.tier])).toEqual([
      ['address', 'personal'],
      ['birth_date', 'personal'],
      ['phone', 'personal'],
    ])
    expect(rows.every((row) => !row.ciphertext.toString('utf8').includes('90000'))).toBe(true)
    const viewer = { personId: carla, roles: ['employee' as const] }
    expect(await core.readField(viewer, carla, 'phone', 'test')).toBe('+55 11 90000-0003')
  })

  it('changes nothing when it runs again', async () => {
    const { plan, written } = await run()
    expect(plan.changes.people.created + plan.changes.people.updated).toBe(0)
    expect(written).toMatchObject({ teams: 0, positions: 0, people: 0, eventsAppended: 0 })
    const { rows } = await pool.query<{ count: string }>('SELECT count(*) FROM people')
    expect(Number(rows[0]?.count)).toBe(6)
  })
})
