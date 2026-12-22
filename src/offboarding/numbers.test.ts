import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { people } from '../core/fixtures.js'
import { testDatabaseUrl } from '../db/test-database.js'
import type { ExitNumbers, ReasonGroup } from './numbers-model.js'
import type { OldReasons } from './old-reasons-model.js'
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
    for (let count = 0; count < 5; count++)
      await addLeaver({
        team: sales,
        endDate: '2026-10-31',
        type: 'Pedido de demissão',
        reason: 'Nova oportunidade',
      })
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
    const { status, body } = await read(people.peopleTeam, '2026')
    expect(status).toBe(200)
    const numbers = body as ExitNumbers
    expect(numbers).toMatchObject({ from: '2026-01-01', to: '2026-12-31', years: ['2027', '2026', '2025'] })
    expect(numbers.company).toMatchObject({
      exits: 16,
      previous: 1,
      decided: { person: 11, company: 5, unknown: 0 },
    })
    expect(reasonsOf(numbers, 'company')).toEqual({
      rows: [{ name: 'Desempenho', count: 5 }],
      rest: 0,
      unnamed: 0,
    })
    expect(numbers.areas).toEqual([
      { id: sales, name: 'Vendas', exits: 10, previous: 0 },
      { id: tech, name: 'Tecnologia', exits: 6, previous: null },
    ])
  })

  it('opens on the current year, next to the whole year before', async () => {
    const { body } = await read(people.payroll)
    expect(body).toMatchObject({ period: '2027', from: '2027-01-01', to: '2027-01-12' })
    expect(body.company).toMatchObject({
      exits: 1,
      previous: 16,
      decided: null,
      talks: { recorded: 1, leftOut: 0, total: 1 },
    })
  })

  it('counts an old name under the current one', async () => {
    expect(reasonsOf((await read(people.payroll, '2026')).body, 'person')).toEqual({
      rows: [
        { name: 'Nova oportunidade', count: 5 },
        { name: renamed, count: 5 },
      ],
      rest: 0,
      unnamed: 1,
    })
  })

  describe('the old reasons', () => {
    const path = '/api/offboarding/old-reasons'
    const page = async () => (await exits.call(people.peopleTeam, 'GET', path)).body as OldReasons

    it('suggests where each old reason goes, and counts it there after one yes', async () => {
      const before = await page()
      const target = before.options.find((reason) => reason.name === renamed)
      expect(before).toMatchObject({
        pending: [{ name: 'Nova oportunidade', decidedBy: 'person', suggestedId: target?.id }],
        merged: [],
      })
      const [item] = before.pending
      if (!item || !target) throw new Error('no suggestion')
      const pairs = [{ key: item.key, reasonId: target.id }]
      const merged = await exits.call(people.peopleTeam, 'POST', `${path}/merge`, { pairs })
      expect(merged.body).toMatchObject({
        pending: [],
        merged: [{ name: 'Nova oportunidade', reasonName: renamed, byName: 'Helena' }],
      })
      expect(reasonsOf((await read(people.payroll, '2026')).body, 'person')?.rows).toEqual([
        { name: renamed, count: 10 },
      ])
      const { rows } = await exits.pool.query('SELECT * FROM exit_reason_merges')
      expect(JSON.stringify(rows)).not.toContain('oportunidade')

      const undone = await exits.call(people.peopleTeam, 'POST', `${path}/undo`, { key: item.key })
      expect(undone.body).toEqual(before)
      expect(reasonsOf((await read(people.payroll, '2026')).body, 'person')?.rows).toHaveLength(2)
    })

    it('takes only a reason of the same side, and only from the people team', async () => {
      const { pending, options } = await page()
      const other = options.find((reason) => reason.decidedBy === 'company')
      const pairs = [{ key: pending[0]?.key, reasonId: other?.id }]
      expect((await exits.call(people.peopleTeam, 'POST', `${path}/merge`, { pairs })).status).toBe(422)
      for (const as of [people.manager, people.ceo, people.payroll]) {
        expect((await exits.call(as, 'GET', path)).status).toBe(403)
        expect((await exits.call(as, 'POST', `${path}/merge`, { pairs })).status).toBe(403)
        expect((await exits.call(as, 'POST', `${path}/undo`, { key: pending[0]?.key })).status).toBe(403)
      }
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
