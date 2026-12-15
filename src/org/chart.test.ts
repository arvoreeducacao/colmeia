import { describe, expect, it } from 'vitest'
import type { Person, Team } from '../core/types.js'
import { buildOrgChart, type ChartArea, isArriving, isPresent, orgChartSchema } from './chart.js'
import { exampleOrg, examplePeopleIds, exampleTeamIds } from './fixtures.js'

const today = '2026-12-15'
const chart = buildOrgChart({ ...exampleOrg, today })

const area = (areas: ChartArea[], name: string) => areas.find((item) => item.name === name) as ChartArea

describe('buildOrgChart', () => {
  it('puts the lead of the company team on top and its child teams as areas, by name', () => {
    expect(chart.top?.name).toBe('Teresa Vasconcelos')
    expect(chart.top?.positionTitle).toBe('CEO')
    expect(chart.areas.map((item) => item.name)).toEqual([
      'Gente e DP',
      'Operações',
      'Pedagógico',
      'Tecnologia',
      'Vendas',
    ])
  })

  it('counts people in the whole subtree, without arrivals or people who left', () => {
    const operations = area(chart.areas, 'Operações')
    expect(operations.lead?.name).toBe('Glória Sampaio')
    expect(operations.headcount).toBe(5)
    expect(area(operations.areas, 'Atendimento').headcount).toBe(2)
  })

  it('counts people on leave as part of the team', () => {
    expect(area(chart.areas, 'Pedagógico').headcount).toBe(3)
  })

  it('lists arrivals under the area of their team, by start date', () => {
    expect(area(chart.areas, 'Tecnologia').arriving.map((person) => person.name)).toEqual(['Elisa Cardim'])
    expect(
      area(area(chart.areas, 'Vendas').areas, 'Novos Negócios').arriving.map((person) => person.name),
    ).toEqual(['Murilo Dantas'])
  })

  it('marks who is arriving', () => {
    expect(chart.people.filter((person) => person.arriving).map((person) => person.name)).toEqual([
      'Elisa Cardim',
      'Murilo Dantas',
    ])
  })

  it('sums the whole company', () => {
    expect(chart.headcount).toBe(28)
    expect(chart.arriving).toBe(2)
    expect(chart.people).toHaveLength(30)
    expect(chart.people.some((person) => person.name === 'Fábio Lopes')).toBe(false)
  })

  it('matches the schema the web reads', () => {
    expect(orgChartSchema.parse(chart)).toEqual(chart)
  })

  it('shows every root team as an area when there is no single company team', () => {
    const teams = exampleOrg.teams.filter((team) => team.id !== exampleTeamIds.company)
    const flat = buildOrgChart({ ...exampleOrg, teams, today })
    expect(flat.areas).toHaveLength(5)
    expect(flat.top?.name).toBe('Teresa Vasconcelos')
  })

  it('leaves the top empty when nobody or more than one person has no leader', () => {
    const teams: Team[] = [
      { id: exampleTeamIds.sales as string, name: 'Vendas', parentId: null, leadId: null },
    ]
    const people = exampleOrg.people.map((person): Person => ({ ...person, leaderId: null }))
    expect(buildOrgChart({ people, teams, positions: [], today }).top).toBeNull()
  })

  it('treats a team whose parent is missing as a root and a missing lead as no lead', () => {
    const orphan: Team = {
      id: exampleTeamIds.data as string,
      name: 'Dados',
      parentId: '00000000-0000-4000-8000-ffffffffffff',
      leadId: examplePeopleIds.fabio as string,
    }
    const result = buildOrgChart({ people: exampleOrg.people, teams: [orphan], positions: [], today })
    expect(result.areas.map((item) => [item.name, item.lead])).toEqual([['Dados', null]])
  })
})

describe('arrival and presence', () => {
  const base = { startDate: '2026-12-21' }

  it('treats a hired candidate as arriving whatever the date', () => {
    expect(isArriving({ status: 'candidate_hired', startDate: null }, today)).toBe(true)
  })

  it('treats onboarding as arriving until the start date', () => {
    expect(isArriving({ ...base, status: 'onboarding' }, today)).toBe(true)
    expect(isArriving({ ...base, status: 'onboarding' }, '2026-12-21')).toBe(false)
    expect(isPresent({ ...base, status: 'onboarding' }, '2026-12-21')).toBe(true)
  })

  it('never counts someone who left', () => {
    expect(isPresent({ status: 'offboarded', startDate: null }, today)).toBe(false)
  })
})
