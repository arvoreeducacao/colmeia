import { describe, expect, it } from 'vitest'
import { clockStatus, localDate, localTime, monthOf, type Punch, summarizePeriod, weekOf } from './clock.js'

const timeZone = 'America/Sao_Paulo'
let sequence = 0
const punch = (at: string): Punch => {
  sequence++
  return { id: `p${sequence}`, personId: 'person', at, source: 'pontotel', externalId: `e${sequence}` }
}

const fullDay = (date: string, start = '09:00', lunchOut = '12:00', lunchIn = '13:00', end = '18:00') =>
  [start, lunchOut, lunchIn, end].map((time) => punch(`${date}T${time}:00-03:00`))

describe('local calendar', () => {
  it('reads dates and times in the company time zone', () => {
    expect(localDate('2026-12-09T01:30:00Z', timeZone)).toBe('2026-12-08')
    expect(localTime('2026-12-08T12:02:00Z', timeZone)).toBe('09:02')
  })

  it('finds the week from monday and the whole month', () => {
    expect(weekOf('2026-12-10')).toEqual({ from: '2026-12-07', to: '2026-12-13' })
    expect(weekOf('2026-12-13')).toEqual({ from: '2026-12-07', to: '2026-12-13' })
    expect(monthOf('2026-02-14')).toEqual({ from: '2026-02-01', to: '2026-02-28' })
  })
})

describe('work days and the hour balance', () => {
  it('adds extra minutes and subtracts missing ones from closed days only', () => {
    const now = new Date('2026-12-10T15:00:00-03:00')
    const punches = [
      ...fullDay('2026-12-07', '09:00', '12:00', '13:00', '18:30'),
      ...fullDay('2026-12-08', '09:10', '12:00', '13:00', '18:00'),
      ...fullDay('2026-12-09', '08:00', '12:00', '13:00', '19:00'),
      punch('2026-12-10T09:02:00-03:00'),
    ]
    const result = summarizePeriod({ punches, from: '2026-12-07', to: '2026-12-11', now, timeZone })
    expect(result.days.map((d) => d.balanceMinutes)).toEqual([30, -10, 120, 0, 0])
    expect(result.balanceMinutes).toBe(140)
    expect(result.days[3]).toMatchObject({ workedMinutes: 358, openSince: '2026-12-10T09:02:00-03:00' })
  })

  it('labels punches as entries and exits in order', () => {
    const now = new Date('2026-12-08T13:30:00-03:00')
    const punches = [punch('2026-12-08T12:00:00-03:00'), punch('2026-12-08T09:02:00-03:00')]
    const [day] = summarizePeriod({ punches, from: '2026-12-08', to: '2026-12-08', now, timeZone }).days
    expect(day?.punches.map((p) => [p.time, p.kind])).toEqual([
      ['09:02', 'in'],
      ['12:00', 'out'],
    ])
    expect(day && clockStatus(day)).toBe('on_break')
  })

  it('flags a past day with a missing punch and leaves it out of the balance', () => {
    const now = new Date('2026-12-09T10:00:00-03:00')
    const punches = [
      punch('2026-12-08T09:00:00-03:00'),
      punch('2026-12-08T12:00:00-03:00'),
      punch('2026-12-08T13:00:00-03:00'),
    ]
    const result = summarizePeriod({ punches, from: '2026-12-08', to: '2026-12-08', now, timeZone })
    expect(result.days[0]).toMatchObject({ incomplete: true, balanceMinutes: 0, openSince: null })
  })

  it('expects nothing on weekends and days off', () => {
    const now = new Date('2026-12-30T10:00:00-03:00')
    const result = summarizePeriod({
      punches: [],
      from: '2026-12-24',
      to: '2026-12-28',
      now,
      timeZone,
      daysOff: new Set(['2026-12-25']),
    })
    expect(result.days.map((d) => d.expectedMinutes)).toEqual([480, 0, 0, 0, 480])
    expect(result.balanceMinutes).toBe(-960)
  })

  it('tells the clock state from the punches of the day', () => {
    const day = (count: number) => ({
      punches: Array.from({ length: count }, () => ({ at: '', time: '', kind: 'in' as const })),
    })
    expect([0, 1, 2, 3, 4].map((count) => clockStatus(day(count)))).toEqual([
      'not_started',
      'working',
      'on_break',
      'working',
      'done',
    ])
  })
})
