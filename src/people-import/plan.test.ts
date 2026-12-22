import { describe, expect, it } from 'vitest'
import type { Person } from '../core/types.js'
import { employee, exampleExport } from './fixtures.js'
import { type CurrentCore, planTeamGuideImport, stableId } from './plan.js'
import { type TeamGuideExport, teamGuideExportSchema } from './teamguide.js'

const options = { today: '2026-12-16', allowedDomains: ['example.com'] }
const parse = (raw: unknown): TeamGuideExport => teamGuideExportSchema.parse(raw)
const empty: CurrentCore = { people: [], teams: [], positions: [] }
const plan = (current: CurrentCore = empty, raw: unknown = exampleExport()) =>
  planTeamGuideImport(parse(raw), current, options)
const personOf = (id: number) => stableId('teamguide', 'person', String(id))
const teamOf = (id: number) => stableId('teamguide', 'team', String(id))

describe('TeamGuide export', () => {
  it('keeps only the fields the import uses', () => {
    const parsed = parse(exampleExport())
    expect(parsed.employees[0]).not.toHaveProperty('cpf')
    expect(parsed.resignations[0]).not.toHaveProperty('lastSalary')
  })
})

describe('TeamGuide import plan', () => {
  it('orders teams parents first and people leaders first', () => {
    const result = plan()
    expect(result.teams.map((team) => team.name)).toEqual(['Empresa', 'Produto', 'Dados', 'Antigo'])
    const order = result.people.map((person) => person.name)
    expect(order.indexOf('Ana Lima')).toBeLessThan(order.indexOf('Bruno Alves'))
    expect(order.indexOf('Bruno Alves')).toBeLessThan(order.indexOf('Carla Souza'))
  })

  it('builds people with team, leader, position with level and status', () => {
    const result = plan()
    const carla = result.people.find((person) => person.id === personOf(3))
    expect(carla).toMatchObject({
      workEmail: 'carla@example.com',
      teamId: teamOf(12),
      leaderId: personOf(2),
      status: 'active',
      startDate: '2024-02-01',
    })
    const position = result.positions.find((item) => item.id === carla?.positionId)
    expect(position).toMatchObject({ title: 'Analista de Dados', level: 'Sênior', track: 'individual' })
    const bruno = result.people.find((person) => person.id === personOf(2))
    expect(bruno).toMatchObject({ preferredName: 'Bia Alves', status: 'on_leave' })
    expect(result.positions.find((item) => item.id === bruno?.positionId)?.track).toBe('leadership')
    expect(result.teams.find((team) => team.id === teamOf(12))?.leadId).toBe(personOf(2))
  })

  it('offboards with the exit date for everyone and seals the type and reason', () => {
    const result = plan()
    expect(result.people.find((person) => person.id === personOf(4))).toMatchObject({
      status: 'offboarded',
      endDate: '2025-06-30',
      teamId: teamOf(12),
      leaderId: null,
    })
    expect(result.fields.filter((field) => field.personId === personOf(4))).toEqual([
      { personId: personOf(4), field: 'exit_type', value: 'Demissão pela empresa' },
      { personId: personOf(4), field: 'exit_reason', value: 'Nova oportunidade' },
    ])
    const exits = result.events.filter((event) => event.type === 'offboarded')
    expect(exits.map((event) => [event.summary, event.tier])).toEqual([
      ['Desligamento', 'general'],
      ['Desligamento', 'general'],
    ])
    expect(JSON.stringify(result.events)).not.toContain('Nova oportunidade')
  })

  it('seals contact fields of present people only', () => {
    expect(plan().fields.filter((field) => !field.field.startsWith('exit_'))).toEqual([
      { personId: personOf(3), field: 'phone', value: '+55 11 90000-0003' },
      { personId: personOf(3), field: 'birth_date', value: '1990-05-01' },
      { personId: personOf(3), field: 'address', value: 'Rua Inventada, 3' },
    ])
  })

  it('turns position and level history into dated events with the reason', () => {
    const carla = plan().events.filter((event) => event.personId === personOf(3))
    expect(carla.map((event) => [event.type, event.occurredAt.slice(0, 10), event.summary])).toEqual([
      ['position_changed', '2024-02-01', 'Cargo: Estagiária de Dados'],
      ['position_changed', '2025-03-01', 'Cargo: Analista de Dados · Nível: Pleno (Promoção)'],
      ['position_changed', '2026-04-01', 'Nível: Sênior (Alteração de nível)'],
      ['team_changed', '2025-03-01', 'Passou para o time Dados'],
    ])
    expect(carla.every((event) => event.tier === 'general' && event.source === 'teamguide')).toBe(true)
  })

  it('reports every row it had to guess or skip', () => {
    expect(plan().problems).toEqual(
      expect.arrayContaining([
        { kind: 'several_teams', employeeId: 3 },
        { kind: 'several_leaders', employeeId: 3 },
        { kind: 'unknown_leader', employeeId: 5 },
        { kind: 'unknown_leader', teamId: 13 },
        { kind: 'duplicate_email', employeeId: 6 },
        { kind: 'missing_email', employeeId: 7 },
        { kind: 'outside_domains', employeeId: 8 },
        { kind: 'offboarded_without_exit', employeeId: 8 },
        { kind: 'no_start_date', employeeId: 8 },
      ]),
    )
  })

  it('keeps one person per e-mail, the active record, with the history of both', () => {
    const result = plan()
    const eva = result.people.filter((person) => person.workEmail === 'eva@example.com')
    expect(eva).toHaveLength(1)
    expect(eva[0]).toMatchObject({ id: personOf(5), status: 'active' })
    expect(
      result.events.find((event) => event.type === 'offboarded' && event.personId === personOf(5)),
    ).toMatchObject({ summary: 'Desligamento', occurredAt: '2023-03-31T12:00:00.000Z' })
  })

  it('matches people already in Colmeia by e-mail and keeps what the import does not know', () => {
    const signedIn: Person = {
      id: '00000000-0000-4000-8000-0000000000aa',
      name: 'Ana',
      preferredName: 'Aninha',
      workEmail: 'Ana@Example.com',
      positionId: null,
      teamId: null,
      leaderId: null,
      status: 'onboarding',
      startDate: null,
      endDate: null,
    }
    const result = plan({ ...empty, people: [signedIn] })
    const ana = result.people.find((person) => person.id === signedIn.id)
    expect(ana).toMatchObject({
      name: 'Ana Lima',
      preferredName: 'Aninha',
      workEmail: 'Ana@Example.com',
      status: 'onboarding',
      startDate: '2024-02-01',
    })
    expect(result.people.find((person) => person.id === personOf(2))?.leaderId).toBe(signedIn.id)
    expect(result.keptStatus).toBe(1)
    expect(result.changes.people).toEqual({ created: result.people.length - 1, updated: 1, unchanged: 0 })
  })

  it('reuses teams and positions that already exist with the same name', () => {
    const team = { id: '00000000-0000-4000-8000-0000000000bb', name: 'dados', parentId: null, leadId: null }
    const position = {
      id: '00000000-0000-4000-8000-0000000000cc',
      title: 'Analista de Dados',
      level: 'Sênior',
      track: 'individual' as const,
    }
    const result = plan({ ...empty, teams: [team], positions: [position] })
    expect(result.people.find((person) => person.id === personOf(3))).toMatchObject({
      teamId: team.id,
      positionId: position.id,
    })
  })

  it('keeps a position the people team renamed or archived, and the seniority of the person', () => {
    const first = plan()
    const analyst = first.positions.find((position) => position.title === 'Analista de Dados')
    if (!analyst) throw new Error('no analyst position')
    const holder = first.people.find((person) => person.positionId === analyst.id)
    if (!holder) throw new Error('no analyst')
    const renamed = {
      ...analyst,
      title: 'Analista de Dados e BI',
      level: null,
      archived: true,
      formerNames: [{ title: analyst.title, level: analyst.level }],
    }
    const seniorityId = '00000000-0000-4000-8000-0000000000dd'
    const people = first.people.map((person) =>
      person.id === holder.id ? { ...person, seniorityId, seniorityName: 'Pleno' } : person,
    )
    const positions = first.positions.map((position) => (position.id === analyst.id ? renamed : position))
    const again = plan({ people, teams: first.teams, positions })
    expect(again.changes.positions).toMatchObject({ created: 0, updated: 0 })
    expect(again.changes.people).toMatchObject({ created: 0, updated: 0 })
    const elsewhere = { ...renamed, id: '00000000-0000-4000-8000-0000000000ee' }
    const matched = plan({ ...empty, positions: [elsewhere] })
    expect(matched.positions).toContainEqual(elsewhere)
    expect(matched.positions.filter((position) => position.title === analyst.title)).toHaveLength(
      first.positions.filter((position) => position.title === analyst.title).length - 1,
    )
  })

  it('plans nothing new when it runs again over its own result', () => {
    const first = plan()
    const again = plan({ people: first.people, teams: first.teams, positions: first.positions })
    expect(again.changes).toEqual({
      teams: { created: 0, updated: 0, unchanged: first.teams.length },
      positions: { created: 0, updated: 0, unchanged: first.positions.length },
      people: { created: 0, updated: 0, unchanged: first.people.length },
    })
    expect(again.events.map((event) => event.id)).toEqual(first.events.map((event) => event.id))
  })

  it('breaks a reporting cycle and says so', () => {
    const raw = {
      ...exampleExport(),
      teams: [],
      resignations: [],
      employees: [
        employee({ id: 31, name: 'Um', email: 'um@example.com', leaders: [32] }),
        employee({ id: 32, name: 'Dois', email: 'dois@example.com', leaders: [31] }),
      ],
    }
    const result = plan(empty, raw)
    expect(result.problems).toContainEqual({ kind: 'leader_cycle', employeeId: 31 })
    expect(result.people.map((person) => person.name)).toEqual(['Um', 'Dois'])
    expect(result.people[0]?.leaderId).toBeNull()
  })
})
