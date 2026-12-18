import { describe, expect, it } from 'vitest'
import type { Punch } from '../clock.js'
import { buildMirror, clockEnabled, type DayOffReason, punchesFor, scheduleFor } from './mirror.js'
import { defaultClockSettings } from './types.js'

const timeZone = 'America/Sao_Paulo'

const punch = (date: string, time: string, index = 0): Punch => ({
  id: `${date}-${time}`,
  personId: 'p1',
  at: new Date(`${date}T${time}:00-03:00`).toISOString(),
  source: 'colmeia',
  externalId: `${date}${time}${index}`,
  recordNumber: index,
  channel: 'web',
})

const day = (date: string, ...times: string[]) => times.map((time, index) => punch(date, time, index))

const mirror = (
  punches: Punch[],
  options: { daysOff?: Map<string, DayOffReason>; startsOn?: string | null; now?: string } = {},
) =>
  buildMirror({
    punches,
    from: '2027-03-01',
    to: '2027-03-07',
    now: new Date(options.now ?? '2027-03-06T12:00:00-03:00'),
    timeZone,
    schedule: scheduleFor(defaultClockSettings, undefined),
    toleranceMinutes: 10,
    minimumBreakMinutes: 60,
    daysOff: options.daysOff ?? new Map(),
    startsOn: options.startsOn ?? null,
  })

describe('who punches', () => {
  const settings = { contractTypes: ['CLT', 'Estágio'], withoutContract: false }

  it('follows the contract type, ignoring case and accents', () => {
    expect(punchesFor(settings, undefined, 'clt')).toBe(true)
    expect(punchesFor(settings, undefined, 'estagio')).toBe(true)
    expect(punchesFor(settings, undefined, 'PJ')).toBe(false)
  })

  it('uses the setting for people without a contract type', () => {
    expect(punchesFor(settings, undefined, null)).toBe(false)
    expect(punchesFor({ ...settings, withoutContract: true }, undefined, '  ')).toBe(true)
  })

  it('lets the exception of the person win over the type', () => {
    expect(punchesFor(settings, { punches: false }, 'CLT')).toBe(false)
    expect(punchesFor(settings, { punches: true }, 'PJ')).toBe(true)
    expect(punchesFor(settings, { punches: null }, 'CLT')).toBe(true)
  })

  it('is on only from the start date', () => {
    expect(clockEnabled({ startsOn: null }, '2027-03-01')).toBe(false)
    expect(clockEnabled({ startsOn: '2027-03-02' }, '2027-03-01')).toBe(false)
    expect(clockEnabled({ startsOn: '2027-03-02' }, '2027-03-02')).toBe(true)
  })

  it('uses the schedule of the person when there is one', () => {
    const custom = [0, 360, 360, 360, 360, 360, 0]
    expect(scheduleFor(defaultClockSettings, { weekdayMinutes: custom }).weekdayMinutes).toEqual(custom)
    expect(scheduleFor(defaultClockSettings, { weekdayMinutes: null }).weekdayMinutes).toEqual(
      defaultClockSettings.weekdayMinutes,
    )
  })
})

describe('month mirror', () => {
  it('counts a full day inside the tolerance as zero balance', () => {
    const { days } = mirror(day('2027-03-01', '09:00', '12:00', '13:00', '18:08'))
    const monday = days[0]
    expect(monday?.workedMinutes).toBe(488)
    expect(monday?.balanceMinutes).toBe(0)
    expect(monday?.flags).toEqual([])
    expect(monday?.breakMinutes).toBe(60)
    expect(monday?.punches.map((p) => p.recordNumber)).toEqual([0, 1, 2, 3])
  })

  it('flags overtime and a short day beyond the tolerance', () => {
    const { days, totals } = mirror([
      ...day('2027-03-01', '09:00', '12:00', '13:00', '19:15'),
      ...day('2027-03-02', '09:00', '12:00', '13:00', '17:00'),
    ])
    expect(days[0]?.flags).toEqual(['overtime'])
    expect(days[0]?.balanceMinutes).toBe(75)
    expect(days[1]?.flags).toEqual(['short'])
    expect(totals.overtimeMinutes).toBe(75)
    expect(totals.shortMinutes).toBe(60)
  })

  it('flags an absence, an incomplete day and a short break', () => {
    const { days, totals } = mirror([
      ...day('2027-03-02', '09:00', '12:00', '13:00'),
      ...day('2027-03-03', '08:58', '12:00', '12:35', '18:00'),
    ])
    expect(days[0]?.flags).toEqual(['absent'])
    expect(days[1]?.flags).toEqual(['incomplete'])
    expect(days[2]?.flags).toEqual(['short_break', 'overtime'])
    expect(totals).toMatchObject({ absences: 3, incompleteDays: 1, shortBreakDays: 1, absenceMinutes: 1440 })
  })

  it('treats a long day with no break as a short break', () => {
    const { days } = mirror(day('2027-03-01', '09:00', '17:00'))
    expect(days[0]?.breakMinutes).toBe(0)
    expect(days[0]?.flags).toContain('short_break')
  })

  it('does not count a day off, a weekend or a day before the start', () => {
    const daysOff = new Map<string, DayOffReason>([
      ['2027-03-03', 'vacation'],
      ['2027-03-04', 'excused'],
    ])
    const { days, totals } = mirror([], { daysOff, startsOn: '2027-03-02' })
    expect(days.map((d) => d.dayOff)).toEqual([
      'before_start',
      null,
      'vacation',
      'excused',
      null,
      'rest',
      'rest',
    ])
    expect(days.map((d) => d.flags)).toEqual([[], ['absent'], [], [], ['absent'], [], []])
    expect(totals.expectedMinutes).toBe(960)
  })

  it('keeps today and later days open', () => {
    const { days, totals } = mirror(day('2027-03-05', '09:00'), { now: '2027-03-05T12:30:00-03:00' })
    const friday = days[4]
    expect(friday?.today).toBe(true)
    expect(friday?.workedMinutes).toBe(210)
    expect(friday?.balanceMinutes).toBe(0)
    expect(friday?.flags).toEqual([])
    expect(days[5]?.future).toBe(true)
    expect(totals.expectedMinutes).toBe(2400)
  })
})
