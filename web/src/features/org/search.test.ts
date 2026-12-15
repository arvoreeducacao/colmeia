import { describe, expect, it } from 'vitest'
import { buildOrgChart } from '../../../../src/org/chart.js'
import { exampleOrg } from '../../../../src/org/fixtures.js'
import { areaMatches, countMatches, normalize, personMatches, shortName } from './search.js'

const chart = buildOrgChart({ ...exampleOrg, today: '2026-12-15' })
const person = (name: string) =>
  chart.people.find((item) => item.name === name) as (typeof chart.people)[number]

describe('search', () => {
  it('ignores accents and case', () => {
    expect(normalize('  Ícaro NOGUEIRA ')).toBe('icaro nogueira')
    expect(personMatches(person('Ícaro Nogueira'), 'icaro')).toBe(true)
  })

  it('finds people by preferred name and position', () => {
    expect(personMatches(person('Vitor Prates'), 'vitinho')).toBe(true)
    expect(personMatches(person('Lara Seixas'), 'engenheira')).toBe(true)
  })

  it('finds an area by its name or its lead', () => {
    const operations = chart.areas.find((area) => area.name === 'Operações')
    expect(operations && areaMatches(operations, 'operacoes')).toBe(true)
    expect(operations && areaMatches(operations, 'glória')).toBe(true)
  })

  it('matches nothing with an empty query', () => {
    expect(personMatches(person('Lara Seixas'), '  ')).toBe(false)
    expect(countMatches(chart.areas, chart.people, '')).toBe(0)
  })

  it('counts matching areas and people once each', () => {
    expect(countMatches(chart.areas, chart.people, 'dados')).toBe(3)
  })
})

describe('shortName', () => {
  it('uses the preferred name or the first name', () => {
    expect(shortName({ name: 'Vitor Prates', preferredName: 'Vitinho' })).toBe('Vitinho')
    expect(shortName({ name: 'Glória Sampaio', preferredName: null })).toBe('Glória')
  })
})
