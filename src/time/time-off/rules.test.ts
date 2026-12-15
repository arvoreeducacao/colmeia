import { describe, expect, it } from 'vitest'
import { holidaysBetween } from '../holidays.js'
import { addYears, checkCoverage, cltIssues, presentByDate, suggestShift, vacationPeriods } from './rules.js'

const holidays = holidaysBetween('2026-01-01', '2027-12-31')
const range = (startDate: string, endDate: string) => ({ startDate, endDate })
const members = ['a', 'b', 'c', 'd', 'e', 'f']
const away = (entries: Record<string, string[]>) =>
  new Map(Object.entries(entries).map(([id, dates]) => [id, new Set(dates)]))

describe('labor rules for vacation', () => {
  it('accepts a vacation of five days or more that starts early in the week', () => {
    expect(cltIssues('vacation', range('2026-12-07', '2026-12-11'), holidays)).toEqual([])
  })

  it('flags a vacation shorter than five days', () => {
    expect(cltIssues('vacation', range('2026-12-07', '2026-12-10'), holidays)).toEqual(['too_short'])
  })

  it('flags a start in the two days before the weekend or a holiday, and on a rest day', () => {
    expect(cltIssues('vacation', range('2026-12-10', '2026-12-20'), holidays)).toEqual(['starts_before_rest'])
    expect(cltIssues('vacation', range('2026-12-23', '2027-01-05'), holidays)).toEqual(['starts_before_rest'])
    expect(cltIssues('vacation', range('2026-12-12', '2026-12-20'), holidays)).toEqual(['starts_on_rest'])
  })

  it('does not apply vacation rules to a day off', () => {
    expect(cltIssues('day_off', range('2026-12-11', '2026-12-11'), holidays)).toEqual([])
  })
})

describe('team coverage', () => {
  it('counts who stays on work days and skips rest days', () => {
    const present = presentByDate(
      members,
      away({ a: ['2026-12-24'] }),
      ['2026-12-24', '2026-12-25', '2026-12-26'],
      holidays,
    )
    expect([...present.values()]).toEqual([5, null, null])
  })

  it('finds the days a request leaves the team below the minimum', () => {
    const current = away({ a: ['2026-12-28', '2026-12-29'], b: ['2026-12-28'] })
    const check = checkCoverage('c', range('2026-12-28', '2026-12-30'), members, current, 4, holidays)
    expect(check).toEqual({ minimum: 4, lowestPresent: 3, shortDays: [{ date: '2026-12-28', present: 3 }] })
  })

  it('says nothing is short without a minimum', () => {
    const check = checkCoverage('c', range('2026-12-28', '2026-12-30'), members, away({}), null, holidays)
    expect(check.shortDays).toEqual([])
    expect(check.lowestPresent).toBe(5)
  })

  it('suggests the nearest dates of the same length that keep the minimum and the rules', () => {
    const current = away({ a: ['2027-01-04', '2027-01-05'], b: ['2027-01-04', '2027-01-05'] })
    const suggestion = suggestShift(
      'vacation',
      'c',
      range('2027-01-04', '2027-01-08'),
      members,
      current,
      4,
      holidays,
      '2026-12-15',
    )
    expect(suggestion).toEqual(range('2027-01-06', '2027-01-10'))
  })
})

describe('vacation balance', () => {
  it('adds a 30 day period per year worked with a deadline one year later', () => {
    const periods = vacationPeriods('2024-03-04', '2026-12-15', [])
    expect(periods.map((p) => [p.acquiredFrom, p.acquiredTo, p.deadline, p.remainingDays])).toEqual([
      ['2024-03-04', '2025-03-03', '2026-03-03', 30],
      ['2025-03-04', '2026-03-03', '2027-03-03', 30],
    ])
  })

  it('takes vacation from the oldest acquired period first', () => {
    const periods = vacationPeriods('2024-03-04', '2026-12-15', [
      range('2025-07-07', '2025-07-26'),
      range('2026-05-04', '2026-05-18'),
    ])
    expect(periods.map((p) => [p.takenDays, p.remainingDays])).toEqual([
      [30, 0],
      [5, 25],
    ])
  })

  it('keeps the last day of february in leap years', () => {
    expect(addYears('2024-02-29', 1)).toBe('2025-02-28')
  })
})
