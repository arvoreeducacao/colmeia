import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { CoreStore } from '../core/store.js'
import { openTestDatabase, testDatabaseUrl } from '../db/test-database.js'
import { exampleOrg, examplePeopleIds } from './fixtures.js'
import { exampleDeskId, exampleOfficePlan } from './office-fixtures.js'
import type { OfficePlan } from './plan.js'
import { PostgresOfficePlans } from './plan-store.js'

const id = (key: string) => examplePeopleIds[key] as string

describe.skipIf(!testDatabaseUrl)('office plan on PostgreSQL', () => {
  let plans: PostgresOfficePlans
  let close: () => Promise<void>

  beforeAll(async () => {
    const db = await openTestDatabase()
    close = db.close
    const core = new CoreStore(db.pool)
    for (const person of exampleOrg.people)
      await core.upsertPerson({ ...person, teamId: null, positionId: null, leaderId: null })
    plans = new PostgresOfficePlans(db.pool)
  })

  afterAll(async () => {
    await close()
  })

  it('reads an empty plan before anyone saves one', async () => {
    expect(await plans.read()).toEqual({ revision: 0, floors: [] })
  })

  it('saves the whole plan and reads it back in the same order', async () => {
    const result = await plans.save({ ...exampleOfficePlan, revision: 0 }, id('marta'))
    expect(result).toEqual({ status: 'saved', plan: { ...exampleOfficePlan, revision: 1 } })
    expect(await plans.read()).toEqual({ ...exampleOfficePlan, revision: 1 })
  })

  it('replaces what was there, freeing desks and removing floors left out', async () => {
    const [third, fourth] = exampleOfficePlan.floors
    if (!third || !fourth) throw new Error('example plan needs two floors')
    const next: OfficePlan = {
      revision: 1,
      floors: [
        {
          ...fourth,
          name: 'Quarto andar',
          islands: fourth.islands.map((island) => ({
            ...island,
            desks: island.desks.map((desk) =>
              desk.id === exampleDeskId(4, 25) ? { ...desk, personId: null, note: 'Reservada' } : desk,
            ),
          })),
        },
      ],
    }
    const result = await plans.save(next, id('marta'))
    expect(result.status).toBe('saved')
    const stored = await plans.read()
    expect(stored.revision).toBe(2)
    expect(stored.floors.map((floor) => floor.name)).toEqual(['Quarto andar'])
    const desk = stored.floors[0]?.islands
      .flatMap((island) => island.desks)
      .find((item) => item.id === exampleDeskId(4, 25))
    expect(desk).toMatchObject({ personId: null, note: 'Reservada' })
  })

  it('refuses a save over an older revision and keeps the stored plan', async () => {
    const before = await plans.read()
    expect(await plans.save({ ...exampleOfficePlan, revision: 1 }, id('marta'))).toEqual({
      status: 'stale',
      revision: before.revision,
    })
    expect(await plans.read()).toEqual(before)
  })
})
