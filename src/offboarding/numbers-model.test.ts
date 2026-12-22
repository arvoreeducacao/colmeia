import { describe, expect, it } from 'vitest'
import {
  areasOf,
  countExits,
  type ExitFact,
  isInside,
  knownReasons,
  reasonsOf,
  safeGroups,
  windowOf,
  yearBefore,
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

const repeat = <T>(value: T, count: number) => Array.from({ length: count }, () => value)

const labels = new Map([
  ['sales', 'Vendas'],
  ['tech', 'Tecnologia'],
  ['people', 'Gente'],
  ['content', 'Conteúdo'],
])

describe('the period', () => {
  it('is a year up to today, next to the whole year before', () => {
    expect(windowOf('2027', today)).toEqual({ from: '2027-01-01', to: today })
    expect(windowOf('2025', today)).toEqual({ from: '2025-01-01', to: '2025-12-31' })
    expect(yearBefore('2027')).toEqual(windowOf('2026', today))
    expect(isInside('2027-03-10', windowOf('2027', today))).toBe(true)
    expect(isInside('2027-03-11', windowOf('2027', today))).toBe(false)
    expect(isInside(null, windowOf('2027', today))).toBe(false)
  })

  it('never shares a day with another period, so changing it subtracts nothing', () => {
    const windows = yearsOf(['2023-06-30'], today).map((year) => windowOf(year, today))
    windows.slice(1).forEach((older, index) => {
      expect(older.to < (windows[index]?.from ?? '')).toBe(true)
    })
  })

  it('offers every year since the first exit', () => {
    expect(yearsOf(['2025-06-30', null, '2027-12-01'], today)).toEqual(['2027', '2026', '2025'])
    expect(yearsOf([], today)).toEqual(['2027'])
  })
})

describe('the reasons', () => {
  it('shows only reasons of five or more and adds up the others', () => {
    const names = [...repeat('Estudos', 7), 'estudos ', ...repeat('Outro', 3), ...repeat('Conduta', 2)]
    expect(reasonsOf(names)).toEqual({ rows: [{ name: 'Estudos', count: 8 }], rest: 5, unnamed: 0 })
  })

  it('hides the smallest one shown when the others would be found by subtraction', () => {
    const names = [...repeat('Estudos', 9), ...repeat('Conduta', 5), ...repeat('Outro', 2)]
    expect(reasonsOf(names)).toEqual({ rows: [{ name: 'Estudos', count: 9 }], rest: 7, unnamed: 0 })
    expect(reasonsOf([...repeat('Estudos', 6), 'Outro'])).toEqual({ rows: [], rest: 7, unnamed: 0 })
  })

  it('does not give away few reasons next to the exits without one', () => {
    expect(reasonsOf([...repeat('Outro', 3), null, null])).toEqual({ rows: [], rest: 5, unnamed: 0 })
    expect(reasonsOf([...repeat('Outro', 3), null])).toBeNull()
    expect(reasonsOf(repeat(null, 6))).toEqual({ rows: [], rest: 0, unnamed: 6 })
  })

  it('finds an old name under the current one, on the same side', () => {
    const known = knownReasons([
      { decidedBy: 'person', name: 'Outra oportunidade', formerNames: ['Nova oportunidade'] },
      { decidedBy: 'company', name: 'Desempenho', formerNames: [] },
    ])
    expect(known('person', ' nova oportunidade')).toBe('Outra oportunidade')
    expect(known('company', 'Nova oportunidade')).toBeUndefined()
    expect(known('company', 'DESEMPENHO')).toBe('Desempenho')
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
    expect(countExits(facts, 3)).toEqual({
      exits: 10,
      previous: 3,
      decided: { person: 7, company: 2, unknown: 1 },
      talks: { recorded: 5, leftOut: 1, total: 7 },
      reasons: [
        { of: 'person', cut: { rows: [{ name: 'Estudos', count: 5 }], rest: 0, unnamed: 2 } },
        { of: 'company', cut: null },
      ],
    })
    expect(countExits(exitsOf(4, { reason: 'Estudos' }), 0)).toMatchObject({
      exits: 4,
      decided: null,
      reasons: [],
    })
  })
})

describe('the areas', () => {
  it('shows the areas with five exits or more and adds up the others', () => {
    const exits = [...repeat('sales', 5), ...repeat('tech', 8), ...repeat('people', 4), null]
    expect(
      areasOf(exits, [...repeat('tech', 6), ...repeat('content', 3), ...repeat('people', 4)], labels),
    ).toEqual({
      areas: [
        { id: 'tech', name: 'Tecnologia', exits: 8, previous: 6 },
        { id: 'sales', name: 'Vendas', exits: 5, previous: 0 },
      ],
      otherAreas: 5,
    })
  })

  it('never lets the others come from a single area', () => {
    const small = [...repeat('sales', 5), ...repeat('tech', 8), ...repeat('people', 2)]
    expect(areasOf(small, [], labels)).toMatchObject({ areas: [{ id: 'tech' }], otherAreas: 7 })
    const loose = [...repeat('sales', 9), ...repeat('tech', 8), ...repeat(null, 6)]
    expect(areasOf(loose, [], labels)).toMatchObject({ areas: [{ id: 'sales' }], otherAreas: 14 })
    expect(areasOf(repeat(null, 6), [], labels)).toEqual({ areas: [], otherAreas: 0 })
  })

  it('hides a second area in the year before when one alone would be found by subtraction', () => {
    const exits = [...repeat('sales', 9), ...repeat('tech', 8), ...repeat('people', 7)]
    const previous = [...repeat('sales', 8), ...repeat('tech', 6), 'people']
    expect(areasOf(exits, previous, labels).areas.map((area) => [area.id, area.previous])).toEqual([
      ['sales', 8],
      ['tech', null],
      ['people', null],
    ])
  })
})

describe('what subtraction gives away', () => {
  let seed = 7
  const random = (limit: number) => {
    seed = (seed * 48271) % 2147483647
    return seed % limit
  }
  const ids = [...labels.keys(), null]
  const someYear = () => ids.flatMap((id) => repeat(id, random(3) === 0 ? 0 : random(12)))
  const outside = (all: readonly (string | null)[], shown: readonly string[]) => {
    const hidden = all.filter((id) => id === null || !shown.includes(id))
    return { count: hidden.length, groups: new Set(hidden).size }
  }

  it('is never less than five exits nor a single area, this year, in the year before and across years', () => {
    for (let round = 0; round < 500; round += 1) {
      const [now, before, older] = [someYear(), someYear(), someYear()]
      const page = areasOf(now, before, labels)
      const pageBefore = areasOf(before, older, labels)
      const shown = page.areas.map((area) => area.id)
      if (shown.length > 0) {
        const others = outside(now, shown)
        expect(page.otherAreas).toBe(others.count)
        expect(others.count === 0 || (others.count >= 5 && others.groups > 1)).toBe(true)
      }
      const known = page.areas.filter((area) => area.previous !== null).map((area) => area.id)
      const learned = [...new Set([...known, ...pageBefore.areas.map((area) => area.id)])]
      if (learned.some((id) => before.includes(id))) {
        const left = outside(before, learned)
        expect(left.count === 0 || (left.count >= 5 && left.groups > 1)).toBe(true)
      }
      for (const area of page.areas)
        if (area.previous)
          expect(pageBefore.areas).toContainEqual(
            expect.objectContaining({ id: area.id, exits: area.previous }),
          )
    }
  })

  it('is never less than five exits nor a single reason', () => {
    const reasons = ['Estudos', 'Carga', 'Salário', 'Outro', null]
    for (let round = 0; round < 500; round += 1) {
      const facts = reasons.flatMap((name) => repeat(name, random(10)))
      const cut = reasonsOf(facts)
      if (!cut) continue
      const rows = cut.rows.map((row) => row.name)
      const hidden = facts.filter((name) => (name === null ? cut.unnamed === 0 : !rows.includes(name)))
      expect(cut.rest).toBe(hidden.length)
      expect(cut.rest === 0 || (cut.rest >= 5 && new Set(hidden).size > 1)).toBe(true)
      expect(cut.rows.every((row) => row.count >= 5)).toBe(true)
    }
  })

  it('keeps nothing shown when there is no second group to join', () => {
    expect(safeGroups([{ count: 3 }])).toEqual({ shown: [], rest: 3 })
  })
})
