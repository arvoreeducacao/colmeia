import { describe, expect, it } from 'vitest'
import {
  addDays,
  addMonths,
  boundsError,
  clampDate,
  dayLabel,
  endOfMonth,
  formatBr,
  gridKey,
  inRange,
  monthTitle,
  monthWeeks,
  outOfBounds,
  parseBr,
  parseIso,
  pickDay,
} from './date.js'

describe('calendar dates', () => {
  it('reads only real calendar dates', () => {
    expect(parseIso('2026-12-15')).toEqual({ year: 2026, month: 12, day: 15 })
    expect(parseIso('2026-02-29')).toBeNull()
    expect(parseIso('2028-02-29')).toEqual({ year: 2028, month: 2, day: 29 })
    expect(parseIso('15/12/2026')).toBeNull()
    expect(parseIso(null)).toBeNull()
  })

  it('adds days and months across years and keeps the day inside short months', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2027-03-01', -1)).toBe('2027-02-28')
    expect(addMonths('2027-01-31', 1)).toBe('2027-02-28')
    expect(addMonths('2027-01-15', -13)).toBe('2025-12-15')
    expect(endOfMonth('2028-02-03')).toBe('2028-02-29')
  })

  it('lays out the month in weeks that start on Sunday', () => {
    const weeks = monthWeeks(2026, 12)
    expect(weeks).toHaveLength(5)
    expect(weeks[0]?.map((cell) => cell.day)).toEqual([
      null,
      null,
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
      '2026-12-05',
    ])
    expect(weeks[4]?.map((cell) => cell.day)).toEqual([
      '2026-12-27',
      '2026-12-28',
      '2026-12-29',
      '2026-12-30',
      '2026-12-31',
      null,
      null,
    ])
    expect(new Set(weeks.flat().map((cell) => cell.key)).size).toBe(35)
    expect(monthWeeks(2026, 2)).toHaveLength(4)
  })
})

describe('Brazilian date text', () => {
  it('shows dd/mm/aaaa', () => {
    expect(formatBr('2027-01-05')).toBe('05/01/2027')
    expect(formatBr(null)).toBe('')
  })

  it('reads what people type with slashes, dots, dashes, spaces or only digits', () => {
    expect(parseBr('05/01/2027')).toBe('2027-01-05')
    expect(parseBr('5/1/2027')).toBe('2027-01-05')
    expect(parseBr(' 05.01.2027 ')).toBe('2027-01-05')
    expect(parseBr('05-01-27')).toBe('2027-01-05')
    expect(parseBr('05012027')).toBe('2027-01-05')
  })

  it('refuses text that is not a real day', () => {
    expect(parseBr('31/02/2027')).toBeNull()
    expect(parseBr('2027-01-05')).toBeNull()
    expect(parseBr('05/13/2027')).toBeNull()
    expect(parseBr('ontem')).toBeNull()
    expect(parseBr('05/01')).toBeNull()
  })

  it('names the month and the day for screen readers', () => {
    expect(monthTitle('2026-12-15')).toBe('dezembro de 2026')
    expect(dayLabel('2026-12-15')).toBe('terça-feira, 15 de dezembro de 2026')
  })
})

describe('limits', () => {
  const bounds = { min: '2026-12-15', max: '2027-03-31' }

  it('says on which side a day falls and pulls it back inside', () => {
    expect(outOfBounds('2026-12-14', bounds)).toBe('before')
    expect(outOfBounds('2027-04-01', bounds)).toBe('after')
    expect(outOfBounds('2027-01-10', bounds)).toBeNull()
    expect(clampDate('2026-01-01', bounds)).toBe('2026-12-15')
    expect(clampDate('2028-01-01', bounds)).toBe('2027-03-31')
  })

  it('explains the limit in the error text', () => {
    expect(boundsError('2026-12-14', bounds)).toBe('Escolha uma data a partir de 15/12/2026.')
    expect(boundsError('2027-04-01', bounds)).toBe('Escolha uma data até 31/03/2027.')
    expect(boundsError('2027-01-10', bounds)).toBeNull()
  })
})

describe('date grid keys', () => {
  it('moves by day and by week with the arrows', () => {
    expect(gridKey('ArrowLeft', '2026-12-01')).toBe('2026-11-30')
    expect(gridKey('ArrowRight', '2026-12-31')).toBe('2027-01-01')
    expect(gridKey('ArrowUp', '2026-12-15')).toBe('2026-12-08')
    expect(gridKey('ArrowDown', '2026-12-29')).toBe('2027-01-05')
  })

  it('goes to Sunday and Saturday of the week with Home and End', () => {
    expect(gridKey('Home', '2026-12-16')).toBe('2026-12-13')
    expect(gridKey('End', '2026-12-16')).toBe('2026-12-19')
  })

  it('changes month with Page Up and Page Down, and year with Shift', () => {
    expect(gridKey('PageUp', '2026-03-31')).toBe('2026-02-28')
    expect(gridKey('PageDown', '2026-12-15')).toBe('2027-01-15')
    expect(gridKey('PageDown', '2026-12-15', true)).toBe('2027-12-15')
    expect(gridKey('PageUp', '2028-02-29', true)).toBe('2027-02-28')
    expect(gridKey('a', '2026-12-15')).toBeNull()
  })
})

describe('picking a period', () => {
  const empty = { start: null, end: null }

  it('takes the start, then the end, and finishes', () => {
    const first = pickDay(empty, '2027-01-10', 'start')
    expect(first).toEqual({ range: { start: '2027-01-10', end: null }, done: false })
    expect(pickDay(first.range, '2027-01-24', 'end')).toEqual({
      range: { start: '2027-01-10', end: '2027-01-24' },
      done: true,
    })
  })

  it('accepts a one day period', () => {
    expect(pickDay({ start: '2027-01-10', end: null }, '2027-01-10', 'end')).toEqual({
      range: { start: '2027-01-10', end: '2027-01-10' },
      done: true,
    })
  })

  it('starts over when the end comes before the start', () => {
    expect(pickDay({ start: '2027-01-10', end: null }, '2027-01-05', 'end')).toEqual({
      range: { start: '2027-01-05', end: null },
      done: false,
    })
  })

  it('moves only the start and keeps the end when the new start still fits', () => {
    const range = { start: '2027-01-10', end: '2027-01-24' }
    expect(pickDay(range, '2027-01-12', 'start')).toEqual({
      range: { start: '2027-01-12', end: '2027-01-24' },
      done: true,
    })
    expect(pickDay(range, '2027-02-01', 'start')).toEqual({
      range: { start: '2027-02-01', end: null },
      done: false,
    })
  })

  it('knows which days are inside the period', () => {
    const range = { start: '2027-01-10', end: '2027-01-24' }
    expect(inRange('2027-01-10', range)).toBe(true)
    expect(inRange('2027-01-24', range)).toBe(true)
    expect(inRange('2027-01-25', range)).toBe(false)
    expect(inRange('2027-01-12', { start: '2027-01-10', end: null })).toBe(false)
  })
})
