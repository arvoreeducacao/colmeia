import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { openTestDatabase, testDatabaseUrl } from '../db/test-database.js'
import { people } from './fixtures.js'
import { CoreStore } from './store.js'
import type { Person } from './types.js'

const person = (
  id: string,
  name: string,
  leaderId: string | null,
  overrides: Partial<Person> = {},
): Person => ({
  id,
  name,
  preferredName: null,
  workEmail: `${name.toLowerCase()}@example.com`,
  positionId: null,
  teamId: null,
  leaderId,
  status: 'active',
  startDate: '2026-01-05',
  endDate: null,
  ...overrides,
})

describe.skipIf(!testDatabaseUrl)('core store on PostgreSQL', () => {
  let store: CoreStore
  let close: () => Promise<void>

  beforeAll(async () => {
    const db = await openTestDatabase()
    close = db.close
    store = new CoreStore(db.pool)
    await store.upsertPerson(person(people.ceo, 'Ana', null))
    await store.upsertPerson(person(people.director, 'Bruno', people.ceo))
    await store.upsertPerson(person(people.manager, 'Carla', people.director))
    await store.upsertPerson(person(people.analyst, 'Davi', people.manager))
    await store.upsertPerson(person(people.peer, 'Eva', people.manager))
  })

  afterAll(async () => {
    await close()
  })

  it('reads a person back with calendar dates as text', async () => {
    expect(await store.getPerson(people.analyst)).toMatchObject({ name: 'Davi', startDate: '2026-01-05' })
    expect(await store.getPerson('00000000-0000-4000-8000-0000000000ff')).toBeUndefined()
  })

  it('answers reporting questions from the stored lines', async () => {
    expect((await store.chainAbove(people.analyst)).map((p) => p.name)).toEqual(['Carla', 'Bruno', 'Ana'])
    expect((await store.directReports(people.manager)).map((p) => p.name)).toEqual(['Davi', 'Eva'])
    expect(await store.isLeaderOf(people.director, people.analyst)).toBe(true)
    expect(await store.isLeaderOf(people.peer, people.analyst)).toBe(false)
  })

  it('emits offboarded once when the status changes', async () => {
    const seen: string[] = []
    store.events.on('person.offboarded', (p) => seen.push(p.id))
    const eva = person(people.peer, 'Eva', people.manager, { status: 'offboarded', endDate: '2026-12-01' })
    await store.upsertPerson(eva)
    await store.upsertPerson(eva)
    expect(seen).toEqual([people.peer])
    expect((await store.listPeople({ status: 'offboarded' })).map((p) => p.name)).toEqual(['Eva'])
  })

  it('stores timeline events once and filters them by the access policy', async () => {
    const base = { personId: people.analyst, source: 'test', ref: null }
    const hired = await store.appendEvent({
      ...base,
      type: 'hired',
      tier: 'general',
      occurredAt: '2026-01-05T12:00:00.000Z',
      summary: 'Contratado',
    })
    await store.appendEvent({ ...hired })
    await store.appendEvent({
      ...base,
      type: 'salary_changed',
      tier: 'pay',
      occurredAt: '2026-06-01T12:00:00.000Z',
      summary: 'Reajuste',
    })
    const asLeader = await store.listEvents({ personId: people.manager, roles: ['employee'] }, people.analyst)
    const asPayroll = await store.listEvents(
      { personId: people.ceo, roles: ['employee', 'payroll'] },
      people.analyst,
    )
    expect(asLeader.map((e) => e.type)).toEqual(['hired'])
    expect(asPayroll.map((e) => e.type)).toEqual(['salary_changed', 'hired'])
  })
})
