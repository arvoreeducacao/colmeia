import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { CoreStore } from '../core/store.js'
import { openTestDatabase, testDatabaseUrl } from '../db/test-database.js'
import { exampleOrg, examplePeopleIds } from './fixtures.js'
import { occupantsFrom } from './my-desk.js'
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

describe.skipIf(!testDatabaseUrl)('a person changing their own desk on PostgreSQL', () => {
  let plans: PostgresOfficePlans
  let close: () => Promise<void>
  const occupantOf = occupantsFrom(exampleOrg.people, '2026-12-15')
  const seat = (key: string, deskId: string | null) => plans.seat({ personId: id(key), deskId, occupantOf })
  const holder = async (deskId: string) =>
    (await plans.read()).floors
      .flatMap((floor) => floor.islands.flatMap((island) => island.desks))
      .find((desk) => desk.id === deskId)?.personId ?? null
  const desksOf = async (key: string) =>
    (await plans.read()).floors
      .flatMap((floor) => floor.islands.flatMap((island) => island.desks))
      .filter((desk) => desk.personId === id(key))
      .map((desk) => desk.id)

  beforeAll(async () => {
    const db = await openTestDatabase()
    close = db.close
    const core = new CoreStore(db.pool)
    for (const person of exampleOrg.people)
      await core.upsertPerson({ ...person, teamId: null, positionId: null, leaderId: null })
    plans = new PostgresOfficePlans(db.pool)
    await plans.save({ ...exampleOfficePlan, revision: 0 }, id('marta'))
  })

  afterAll(async () => {
    await close()
  })

  it('moves a person to a free desk, frees the old one and moves the revision on', async () => {
    expect(await seat('diego', exampleDeskId(4, 7))).toEqual({ status: 'seated', revision: 2 })
    expect(await desksOf('diego')).toEqual([exampleDeskId(4, 7)])
    expect(await holder(exampleDeskId(4, 1))).toBeNull()
  })

  it('keeps the revision when nothing changes', async () => {
    expect(await seat('diego', exampleDeskId(4, 7))).toEqual({ status: 'seated', revision: 2 })
    expect(await seat('murilo', null)).toEqual({ status: 'seated', revision: 2 })
  })

  it('refuses taken, reserved, kept and missing desks without touching the seats', async () => {
    expect(await seat('diego', exampleDeskId(4, 25))).toEqual({ status: 'desk_taken', revision: 2 })
    expect(await seat('diego', exampleDeskId(4, 30))).toEqual({ status: 'desk_reserved', revision: 2 })
    expect(await seat('diego', exampleDeskId(4, 18))).toEqual({ status: 'desk_reserved', revision: 2 })
    expect(await seat('diego', '00000000-0000-4000-8000-999999999999')).toEqual({
      status: 'unknown_desk',
      revision: 2,
    })
    expect(await desksOf('diego')).toEqual([exampleDeskId(4, 7)])
    expect(await holder(exampleDeskId(4, 25))).toBe(id('marta'))
  })

  it('hands over the desk of someone who left the company', async () => {
    expect((await seat('nina', exampleDeskId(4, 34))).status).toBe('seated')
    expect(await holder(exampleDeskId(4, 34))).toBe(id('nina'))
    expect(await desksOf('fabio')).toEqual([])
  })

  it('lets a person leave their desk', async () => {
    expect((await seat('nina', null)).status).toBe('seated')
    expect(await desksOf('nina')).toEqual([])
  })

  it('lets only one of many people who pick the same desk at once win', async () => {
    const keys = ['pedro', 'tiago', 'clara', 'sofia', 'jorge', 'igor']
    const results = await Promise.all(keys.map((key) => seat(key, exampleDeskId(4, 9))))
    expect(results.filter((result) => result.status === 'seated')).toHaveLength(1)
    expect(results.filter((result) => result.status === 'desk_taken')).toHaveLength(keys.length - 1)
    const winner = await holder(exampleDeskId(4, 9))
    expect(keys.map(id)).toContain(winner)
  })

  it('keeps one desk when the same person picks two desks at once', async () => {
    const results = await Promise.all([seat('lara', exampleDeskId(3, 6)), seat('lara', exampleDeskId(3, 7))])
    expect(results.every((result) => result.status === 'seated')).toBe(true)
    expect(await desksOf('lara')).toHaveLength(1)
  })

  it('makes a whole plan save over an older revision fail after a person moves', async () => {
    const before = await plans.read()
    expect((await seat('yasmin', exampleDeskId(4, 46))).status).toBe('seated')
    expect(await plans.save(before, id('marta'))).toEqual({ status: 'stale', revision: before.revision + 1 })
    expect(await holder(exampleDeskId(4, 46))).toBe(id('yasmin'))
  })
})
