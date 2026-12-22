import { describe, expect, it } from 'vitest'
import {
  areasOf,
  countExits,
  currentReasonNames,
  cutOf,
  type ExitFact,
  isInside,
  LAST_12_MONTHS,
  sameWindowBefore,
  windowOf,
  yearsOf,
} from './numbers-model.js'

const today = '2027-03-10'

const exitsOf = (count: number, patch: Partial<ExitFact> = {}): ExitFact[] =>
  Array.from({ length: count }, () => ({
    area: 'sales',
    voluntary: true,
    reason: null,
    talk: null,
    ...patch,
  }))

const repeat = (name: string, count: number) => Array.from({ length: count }, () => name)

describe('the period', () => {
  it('covers twelve months up to today, or a year up to today', () => {
    expect(windowOf(LAST_12_MONTHS, today)).toEqual({ from: '2026-03-11', to: today })
    expect(windowOf('2027', today)).toEqual({ from: '2027-01-01', to: today })
    expect(windowOf('2025', today)).toEqual({ from: '2025-01-01', to: '2025-12-31' })
  })

  it('compares with the same days of the year before', () => {
    expect(sameWindowBefore(windowOf('2027', today))).toEqual({ from: '2026-01-01', to: '2026-03-10' })
    expect(sameWindowBefore({ from: '2028-02-29', to: '2028-03-01' })).toEqual({
      from: '2027-02-28',
      to: '2027-03-01',
    })
    expect(isInside('2027-03-10', windowOf('2027', today))).toBe(true)
    expect(isInside('2027-03-11', windowOf('2027', today))).toBe(false)
    expect(isInside(null, windowOf('2027', today))).toBe(false)
  })

  it('offers every year since the first exit', () => {
    expect(yearsOf(['2025-06-30', null, '2027-12-01'], today)).toEqual(['2027', '2026', '2025'])
    expect(yearsOf([], today)).toEqual(['2027'])
  })
})

describe('a cut', () => {
  it('shows only groups of five or more and adds up the others', () => {
    const names = [
      ...repeat('Estudos', 7),
      ...repeat('estudos ', 1),
      ...repeat('Outro', 3),
      ...repeat('Conduta', 2),
    ]
    expect(cutOf(names)).toEqual({ rows: [{ name: 'Estudos', count: 8 }], rest: 5 })
  })

  it('hides the smallest group too when the others would be found by subtraction', () => {
    const names = [...repeat('Estudos', 9), ...repeat('Conduta', 5), ...repeat('Outro', 2)]
    expect(cutOf(names)).toEqual({ rows: [{ name: 'Estudos', count: 9 }], rest: 7 })
    expect(cutOf([...repeat('Estudos', 6), 'Outro'])).toEqual({ rows: [], rest: 7 })
    expect(cutOf([])).toEqual({ rows: [], rest: 0 })
  })
})

describe('the names of the reasons', () => {
  it('counts an old name under the current one, on the same side', () => {
    const current = currentReasonNames([
      { decidedBy: 'person', name: 'Outra oportunidade', formerNames: ['Nova oportunidade'] },
      { decidedBy: 'company', name: 'Desempenho', formerNames: [] },
    ])
    expect(current('person', ' nova oportunidade')).toBe('Outra oportunidade')
    expect(current('company', 'Nova oportunidade')).toBe('Nova oportunidade')
    expect(current('company', 'DESEMPENHO')).toBe('Desempenho')
  })
})

describe('the counts', () => {
  it('splits who asked to leave from the others, and counts the talks', () => {
    const facts = [
      ...exitsOf(5, { reason: 'Estudos', talk: 'recorded' }),
      ...exitsOf(1, { talk: 'left_out' }),
      ...exitsOf(1, { talk: 'missing' }),
      ...exitsOf(2, { voluntary: false, reason: 'Desempenho' }),
      ...exitsOf(1, { voluntary: null }),
    ]
    expect(countExits(facts, 3, 'company')).toEqual({
      exits: 10,
      previous: 3,
      decided: { person: 7, company: 2, unknown: 1 },
      talks: { recorded: 5, leftOut: 1, total: 7 },
      reasons: [
        { of: 'person', cut: { rows: [{ name: 'Estudos', count: 5 }], rest: 0, unnamed: 2 } },
        { of: 'company', cut: null },
      ],
    })
  })

  it('gives an area only what comes from five exits or more', () => {
    const facts = [
      ...exitsOf(5, { talk: 'recorded', reason: 'Estudos' }),
      ...exitsOf(2, { voluntary: false }),
    ]
    expect(countExits(facts, 3, 'area')).toMatchObject({
      exits: 7,
      previous: null,
      decided: null,
      talks: null,
      reasons: [{ of: 'all', cut: { rows: [{ name: 'Estudos', count: 5 }], rest: 0, unnamed: 2 } }],
    })
    expect(countExits(exitsOf(6), 0, 'area')).toMatchObject({
      previous: 0,
      decided: { person: 6, company: 0, unknown: 0 },
    })
  })

  it('gives only the total below five exits', () => {
    expect(countExits(exitsOf(4, { reason: 'Estudos' }), 0, 'company')).toMatchObject({
      exits: 4,
      decided: null,
      reasons: [],
    })
  })
})

describe('the areas', () => {
  const labels = new Map([
    ['sales', 'Vendas'],
    ['tech', 'Tecnologia'],
    ['people', 'Gente'],
  ])

  it('shows the areas with five exits or more and adds up the others', () => {
    const facts = [
      ...exitsOf(5),
      ...exitsOf(8, { area: 'tech' }),
      ...exitsOf(4, { area: 'people' }),
      ...exitsOf(1, { area: null }),
    ]
    const { areas, otherAreas } = areasOf(facts, [...repeat('tech', 6), 'sales', null], labels)
    expect(areas.map(({ name, exits, previous }) => [name, exits, previous])).toEqual([
      ['Tecnologia', 8, 6],
      ['Vendas', 5, null],
    ])
    expect(otherAreas).toBe(5)
  })

  it('hides the smallest area when the one left out would be found by subtraction', () => {
    const facts = [...exitsOf(5), ...exitsOf(8, { area: 'tech' }), ...exitsOf(2, { area: 'people' })]
    const { areas, otherAreas } = areasOf(facts, [], labels)
    expect(areas.map((area) => area.name)).toEqual(['Tecnologia'])
    expect(otherAreas).toBe(7)
  })
})
