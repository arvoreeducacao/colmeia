import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { people } from '../core/fixtures.js'
import { testDatabaseUrl } from '../db/test-database.js'
import type { ExitNumbers, ReasonGroup } from './numbers-model.js'
import { asked, type Exits, helena, openExits, testPerson } from './testing.js'

const reasonsOf = (numbers: ExitNumbers, of: ReasonGroup['of']) =>
  numbers.company.reasons.find((group) => group.of === of)?.cut

const sales = randomUUID()
const tech = randomUUID()

describe.skipIf(!testDatabaseUrl)('the numbers of the exits', () => {
  let exits: Exits
  let renamed: string

  const read = (as: string, period = '') =>
    exits.call(as, 'GET', `/api/offboarding/numbers${period && `?period=${period}`}`)

  const addLeaver = async (input: { team: string; endDate: string; type?: string; reason?: string }) => {
    const id = randomUUID()
    const name = `Pessoa${id.slice(0, 8)}`
    await exits.core.upsertPerson({
      ...testPerson(id, name, null),
      teamId: input.team,
      status: 'offboarded',
      endDate: input.endDate,
    })
    if (input.type) await exits.core.writeField(id, 'exit_type', input.type)
    if (input.reason) await exits.core.writeField(id, 'exit_reason', input.reason)
  }

  beforeAll(async () => {
    exits = await openExits()
    await exits.core.upsertTeam({ id: sales, name: 'Vendas', parentId: null, leadId: null })
    await exits.core.upsertTeam({ id: tech, name: 'Tecnologia', parentId: null, leadId: null })
    const lara = await exits.core.getPerson(people.analyst)
    if (!lara) throw new Error('no person')
    await exits.core.upsertPerson({ ...lara, teamId: sales })

    const left = { team: sales, endDate: '2026-08-31', type: 'Pedido de demissão' }
    for (let count = 0; count < 5; count++) await addLeaver({ ...left, reason: asked.reason })
    for (let count = 0; count < 5; count++)
      await addLeaver({
        team: tech,
        endDate: '2026-09-30',
        type: 'Demissão pela empresa',
        reason: 'Desempenho',
      })
    await addLeaver({ ...left, team: tech })
    await addLeaver({ team: tech, endDate: '2025-08-31', type: 'Pedido de demissão' })

    const id = await exits.accept(await exits.requestLeave())
    exits.clock.now = new Date('2027-01-12T12:00:00Z')
    await exits.call(people.peopleTeam, 'PUT', `/api/offboarding/${id}/talk`, {
      happenedOn: '2027-01-11',
      heldBy: people.peopleTeam,
      reason: 'Estudos',
      notes: 'Vai fazer um mestrado.',
    })
    await exits.core.upsertPerson({ ...lara, teamId: sales, status: 'offboarded', endDate: '2027-01-12' })

    const { reasons } = (await exits.call(people.peopleTeam, 'GET', '/api/offboarding/reasons')).body
    const reason = reasons.find((item: { name: string }) => item.name === asked.reason)
    renamed = 'Proposta de outra empresa'
    await exits.call(people.peopleTeam, 'PUT', `/api/offboarding/reasons/${reason.id}`, { name: renamed })
  })

  afterAll(async () => {
    await exits?.close()
  })

  it('counts the exits by area and reason, with the talks that were recorded', async () => {
    const { status, body } = await read(people.peopleTeam)
    expect(status).toBe(200)
    const numbers = body as ExitNumbers
    expect(numbers).toMatchObject({ from: '2026-01-13', to: '2027-01-12', years: ['2027', '2026', '2025'] })
    expect(numbers.company).toMatchObject({
      exits: 12,
      previous: 1,
      decided: { person: 7, company: 5, unknown: 0 },
      talks: { recorded: 1, leftOut: 0, total: 1 },
    })
    expect(reasonsOf(numbers, 'company')).toEqual({
      rows: [{ name: 'Desempenho', count: 5 }],
      rest: 0,
      unnamed: 0,
    })
    expect(numbers.areas.map(({ name, exits: count }) => [name, count])).toEqual([
      ['Tecnologia', 6],
      ['Vendas', 6],
    ])
  })

  it('counts an old name under the current one, and the reason of the talk before the one of the ask', async () => {
    expect(reasonsOf((await read(people.payroll)).body, 'person')).toEqual({ rows: [], rest: 6, unnamed: 1 })
    expect(reasonsOf((await read(people.payroll, '2026')).body, 'person')).toEqual({
      rows: [{ name: renamed, count: 5 }],
      rest: 0,
      unnamed: 1,
    })
  })

  it('is only for the people team and payroll', async () => {
    for (const as of [people.manager, people.ceo]) expect((await read(as)).status).toBe(403)
    expect((await read(people.peopleTeam, 'ontem')).status).toBe(422)
  })

  it('records who read the reasons, and reads none when there are few exits', async () => {
    const audit = async () =>
      (
        await exits.pool.query<{ field: string; count: number }>(
          `SELECT field, count(*)::int AS count FROM read_audit WHERE purpose = 'exit_numbers' AND viewer_id = $1 GROUP BY field ORDER BY field`,
          [helena.personId],
        )
      ).rows
    const before = await audit()
    expect(before.map((row) => row.field)).toEqual(['exit_reason', 'exit_type'])
    expect((await read(people.peopleTeam, '2025')).body.company).toMatchObject({ exits: 1, decided: null })
    expect(await audit()).toEqual(before)
  })
})
