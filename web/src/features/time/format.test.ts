import { describe, expect, it } from 'vitest'
import {
  dayMonth,
  dayNumber,
  daysBetween,
  formatBalance,
  formatClock,
  formatHours,
  monthLabel,
  monthsBetween,
  rangeLabel,
  shiftMonth,
} from './format.js'

describe('time formats', () => {
  it('writes the clock as hours and minutes', () => {
    expect(formatClock(198)).toBe('3:18')
    expect(formatClock(5)).toBe('0:05')
    expect(formatClock(-3)).toBe('0:00')
  })

  it('writes durations and signed balances', () => {
    expect(formatHours(482)).toBe('8h02')
    expect(formatHours(480)).toBe('8h')
    expect(formatHours(45)).toBe('45min')
    expect(formatBalance(80)).toBe('+1h20')
    expect(formatBalance(-45)).toBe('−45min')
    expect(formatBalance(0)).toBe('0h')
  })

  it('names months and moves between them', () => {
    expect(monthLabel('2026-12')).toBe('Dezembro de 2026')
    expect(shiftMonth('2026-12', 1)).toBe('2027-01')
    expect(shiftMonth('2026-01', -1)).toBe('2025-12')
    expect(monthsBetween('2026-12-07', '2027-01-03')).toBe('dezembro e janeiro')
    expect(dayNumber('2026-12-07')).toBe('7')
  })

  it('writes short dates and ranges the way the calendar shows them', () => {
    expect(dayMonth('2027-01-03')).toBe('3/jan')
    expect(rangeLabel('2026-12-21', '2026-12-30')).toBe('21 a 30/dez')
    expect(rangeLabel('2026-12-28', '2027-01-03')).toBe('28/dez a 3/jan')
    expect(rangeLabel('2026-12-24', '2026-12-24')).toBe('24/dez')
    expect(daysBetween('2026-12-28', '2027-01-03')).toBe(7)
  })
})
