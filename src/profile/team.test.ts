import { describe, expect, it } from 'vitest'
import type { Person } from '../core/types.js'
import { exampleOrg, examplePeopleIds } from '../org/fixtures.js'
import { buildMyTeam } from './team.js'

const id = (key: string) => examplePeopleIds[key] as string
const today = '2026-12-15'
const teamOf = (key: string) => buildMyTeam({ ...exampleOrg, viewerId: id(key), today })
const names = (people: { name: string }[]) => people.map((person) => person.name)

describe('buildMyTeam', () => {
  it('starts with the people who report to the viewer, then each leader below with their people', () => {
    const team = teamOf('jorge')
    expect(team.sections.map((section) => [section.leader.name, section.direct])).toEqual([
      ['Jorge Antunes', true],
      ['Lívia Moraes', false],
      ['Sofia Rangel', false],
    ])
    expect(names(team.sections[0]?.people ?? [])).toEqual(['Lívia Moraes', 'Sofia Rangel'])
    expect(team.size).toBe(8)
  })

  it('counts how many people each member leads and keeps their position and team', () => {
    const [direct] = teamOf('jorge').sections
    expect(direct?.people[0]).toMatchObject({
      name: 'Lívia Moraes',
      positionTitle: 'Coordenadora de Vendas',
      teamName: 'Novos Negócios',
      reportsCount: 4,
    })
  })

  it('marks who is arriving or on leave', () => {
    const livia = teamOf('jorge').sections[1]?.people ?? []
    expect(livia.find((person) => person.id === id('murilo'))?.group).toBe('arriving')
    expect(livia.find((person) => person.id === id('diego'))?.group).toBe('active')
    expect(teamOf('cecilia').sections[0]?.people.find((person) => person.id === id('hugo'))?.group).toBe(
      'on_leave',
    )
  })

  it('leaves out people who already left', () => {
    const team = teamOf('otilia')
    expect(names(team.sections[0]?.people ?? [])).toEqual(['Breno Sales'])
    expect(team.size).toBe(1)
  })

  it('answers an empty team for someone who leads nobody', () => {
    expect(teamOf('lara')).toEqual({ size: 0, sections: [] })
  })

  it('stops on a reporting loop instead of walking it forever', () => {
    const person = (key: string, leaderId: string): Person => ({
      id: `00000000-0000-4000-8000-eeee0000000${key}`,
      name: `Pessoa ${key}`,
      preferredName: null,
      workEmail: `pessoa${key}@example.com`,
      positionId: null,
      teamId: null,
      leaderId,
      status: 'active',
      startDate: '2024-01-01',
      endDate: null,
    })
    const first = person('1', '00000000-0000-4000-8000-eeee00000002')
    const second = person('2', first.id)
    const team = buildMyTeam({ people: [first, second], teams: [], positions: [], viewerId: first.id, today })
    expect(team.size).toBe(1)
    expect(team.sections).toHaveLength(1)
  })
})
