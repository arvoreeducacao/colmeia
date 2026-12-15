import { describe, expect, it } from 'vitest'
import { exampleOpenings } from '../../../../src/careers/fixtures.js'
import { toCard } from '../../../../src/careers/openings.js'
import {
  filterOpenings,
  formatQuoteMonth,
  formatRating,
  placeOptions,
  safeExternalUrl,
  teamOptions,
  workplaceLabel,
} from './format.js'

const cards = exampleOpenings.map(toCard)
const none = { query: '', team: null, place: null }

describe('careers format', () => {
  it('describes where the work happens', () => {
    expect(workplaceLabel({ mode: 'remote', city: null })).toBe('Remoto')
    expect(workplaceLabel({ mode: 'remote', city: 'Recife' })).toBe('Remoto')
    expect(workplaceLabel({ mode: 'hybrid', city: 'Rio de Janeiro' })).toBe('Híbrido · Rio de Janeiro')
    expect(workplaceLabel({ mode: 'onsite', city: null })).toBe('Presencial')
  })

  it('formats the rating and the month of a quote', () => {
    expect(formatRating(4.3)).toBe('4,3')
    expect(formatRating(4)).toBe('4,0')
    expect(formatQuoteMonth('2026-11')).toBe('nov/2026')
    expect(formatQuoteMonth('2027-03')).toBe('mar/2027')
  })

  it('offers each team and place once, remote last', () => {
    expect(teamOptions(cards)).toEqual(['Design', 'Marketing', 'Novos Negócios', 'Tecnologia'])
    const places = placeOptions(cards)
    expect(places.at(-1)).toBe('remote')
    expect(new Set(places).size).toBe(places.length)
  })

  it('filters by words without accents or case, by team and by place', () => {
    expect(filterOpenings(cards, none)).toHaveLength(cards.length)
    expect(filterOpenings(cards, { ...none, query: 'sdr junior' }).map((c) => c.slug)).toEqual(['sdr-junior'])
    expect(filterOpenings(cards, { ...none, query: 'NEGÓCIOS' }).map((c) => c.slug)).toEqual([
      'sdr-junior',
      'closer-junior',
    ])
    expect(filterOpenings(cards, { ...none, team: 'Design' }).map((c) => c.slug)).toEqual([
      'product-designer',
    ])
    expect(
      filterOpenings(cards, { ...none, place: 'remote' }).every((c) => c.workplace.mode === 'remote'),
    ).toBe(true)
    expect(filterOpenings(cards, { ...none, query: 'astronauta' })).toEqual([])
  })

  it('keeps only https links from the content', () => {
    expect(safeExternalUrl('https://example.com/talent-pool')).toBe('https://example.com/talent-pool')
    expect(safeExternalUrl('http://example.com')).toBeNull()
    expect(safeExternalUrl('javascript:alert(1)')).toBeNull()
    expect(safeExternalUrl('not a url')).toBeNull()
    expect(safeExternalUrl(null)).toBeNull()
  })
})
