import { describe, expect, it } from 'vitest'
import { formatCalendarDate, initials, interpolate, plural } from './format.js'

const people = { zero: 'nenhuma pessoa', one: '{count} pessoa', other: '{count} pessoas' }

describe('plural', () => {
  it('uses the zero form for zero', () => {
    expect(plural(0, people)).toBe('nenhuma pessoa')
  })

  it('counts zero with the other form when the text has no zero form', () => {
    expect(plural(0, { one: '1 pessoa', other: '{count} pessoas' })).toBe('0 pessoas')
  })

  it('uses the one form for one', () => {
    expect(plural(1, people)).toBe('1 pessoa')
  })

  it('uses the other form and formats thousands in Portuguese', () => {
    expect(plural(1420, people)).toBe('1.420 pessoas')
  })
})

describe('interpolate', () => {
  it('replaces known keys and keeps unknown ones', () => {
    expect(interpolate('{name} lidera {team} {x}', { name: 'Ana', team: 'Design' })).toBe(
      'Ana lidera Design {x}',
    )
  })
})

describe('formatCalendarDate', () => {
  it('formats a calendar date without shifting the day', () => {
    expect(formatCalendarDate('2026-12-01')).toBe('1 de dez')
  })

  it('formats the long style with the year', () => {
    expect(formatCalendarDate('2026-01-20', 'long')).toBe('20 de janeiro de 2026')
  })

  it('returns anything that is not a calendar date as it is', () => {
    expect(formatCalendarDate('soon')).toBe('soon')
  })
})

describe('initials', () => {
  it('takes the first and last name', () => {
    expect(initials('Marta de Souza Quintela')).toBe('MQ')
  })

  it('takes one letter for a single name', () => {
    expect(initials(' rui ')).toBe('R')
    expect(initials('Rafael (LinkedIn)')).toBe('R')
    expect(initials('Ana Lima (indicação)')).toBe('AL')
    expect(initials('"Bia" Souza')).toBe('BS')
  })
})
