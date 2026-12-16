import { describe, expect, it } from 'vitest'
import {
  daysLate,
  daysSince,
  formatClockOrDay,
  formatCriterionScore,
  formatDueDate,
  formatDuration,
  formatNumber,
  formatPay,
  formatRelativeTime,
  formatScore,
  funnelHeights,
} from './format.js'

const at = (y: number, m: number, d: number, h = 12, min = 0) => new Date(y, m - 1, d, h, min)

describe('recruiting format', () => {
  it('formats numbers and scores the Brazilian way', () => {
    expect(formatNumber(1240)).toBe('1.240')
    expect(formatScore(9.1)).toBe('9,1')
    expect(formatScore(8)).toBe('8,0')
    expect(formatCriterionScore(9)).toBe('9')
    expect(formatCriterionScore(8.5)).toBe('8,5')
  })

  it('formats a single pay, a range and commission', () => {
    expect(formatPay({ currency: 'BRL', min: 2000, max: null, commission: true })).toBe('R$ 2.000 + comissão')
    expect(formatPay({ currency: 'BRL', min: 9000, max: 12000, commission: false })).toBe('R$ 9.000 a 12.000')
    expect(formatPay({ currency: 'BRL', min: 5000, max: 5000, commission: false })).toBe('R$ 5.000')
  })

  it('formats a due date with weekday and short month', () => {
    expect(formatDueDate('2026-12-11')).toBe('sex, 11/dez')
    expect(formatDueDate('2027-01-05')).toBe('ter, 5/jan')
  })

  it('counts late days only after the due date', () => {
    expect(daysLate('2026-12-11', at(2026, 12, 15))).toBe(4)
    expect(daysLate('2026-12-15', at(2026, 12, 15))).toBe(0)
    expect(daysLate('2026-12-20', at(2026, 12, 15))).toBe(0)
    expect(daysLate(null, at(2026, 12, 15))).toBe(0)
  })

  it('counts calendar days since a moment', () => {
    expect(daysSince(at(2026, 12, 9, 23).toISOString(), at(2026, 12, 15, 8))).toBe(6)
  })

  it('formats relative times from minutes to dates', () => {
    const now = at(2026, 12, 15, 15, 0)
    expect(formatRelativeTime(at(2026, 12, 15, 14, 59).toISOString(), now)).toBe('1 min')
    expect(formatRelativeTime(now.toISOString(), now)).toBe('agora')
    expect(formatRelativeTime(at(2026, 12, 15, 14, 48).toISOString(), now)).toBe('12 min')
    expect(formatRelativeTime(at(2026, 12, 15, 13, 55).toISOString(), now)).toBe('1 h')
    expect(formatRelativeTime(at(2026, 12, 14, 9, 0).toISOString(), now)).toBe('ontem')
    expect(formatRelativeTime(at(2026, 12, 2, 9, 0).toISOString(), now)).toBe('2/dez')
  })

  it('formats the time of a moment today and the day of an older one', () => {
    const now = at(2026, 12, 15, 15, 0)
    expect(formatClockOrDay(at(2026, 12, 15, 9, 5).toISOString(), now)).toBe('09:05')
    expect(formatClockOrDay(at(2026, 12, 14, 18, 0).toISOString(), now)).toBe('14/dez')
  })

  it('formats call durations', () => {
    expect(formatDuration(400)).toBe('6:40')
    expect(formatDuration(59)).toBe('0:59')
  })

  it('scales funnel bars by log so small stages stay visible', () => {
    expect(funnelHeights([412, 38, 21, 12, 6, 3])).toEqual([22, 13, 11, 9, 7, 5])
    expect(funnelHeights([31, 9, 0])).toEqual([22, 15, 4])
    expect(funnelHeights([0, 0])).toEqual([4, 4])
  })
})
