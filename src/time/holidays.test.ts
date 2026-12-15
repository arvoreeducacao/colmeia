import { describe, expect, it } from 'vitest'
import { easterSunday, holidaysBetween, nationalHolidays } from './holidays.js'

describe('holidays', () => {
  it('finds easter for known years', () => {
    expect(easterSunday(2026)).toBe('2026-04-05')
    expect(easterSunday(2027)).toBe('2027-03-28')
  })

  it('lists the national holidays with good friday', () => {
    expect(nationalHolidays(2026)).toContain('2026-04-03')
    expect(nationalHolidays(2026)).toContain('2026-11-20')
    expect(nationalHolidays(2026)).toHaveLength(10)
  })

  it('keeps only the days inside the range, across years, with company days off', () => {
    expect([...holidaysBetween('2026-12-20', '2027-01-05', ['2026-12-24'])].sort()).toEqual([
      '2026-12-24',
      '2026-12-25',
      '2027-01-01',
    ])
  })
})
