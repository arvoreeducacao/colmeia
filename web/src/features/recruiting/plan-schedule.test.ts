import { describe, expect, it } from 'vitest'
import { draftOf, formatSchedule, scheduleBounds, scheduleOf } from './plan-schedule.js'

const now = Date.parse('2026-12-23T01:30:00.000Z')

describe('interview date', () => {
  it('reads and writes the date in Brasília time', () => {
    const at = '2026-12-30T01:00:00.000Z'
    expect(draftOf(at)).toEqual({ date: '2026-12-29', time: '22:00' })
    expect(scheduleOf({ date: '2026-12-29', time: '22:00' }, null, now)).toEqual({ at, problem: null })
    expect(formatSchedule(at)).toContain('29 de dezembro')
    expect(scheduleBounds(now)).toEqual({ min: '2026-12-22', max: '2027-04-21' })
  })

  it('asks for both fields and refuses the past and the far future', () => {
    expect(scheduleOf({ date: null, time: null }, null, now)).toEqual({ at: null, problem: null })
    expect(scheduleOf({ date: '2026-12-29', time: null }, null, now).problem).toBe('half')
    expect(scheduleOf({ date: '2026-12-22', time: '22:00' }, null, now).problem).toBe('range')
    expect(scheduleOf({ date: '2027-05-01', time: '10:00' }, null, now).problem).toBe('range')
  })

  it('keeps a saved date that already passed', () => {
    const saved = '2026-12-22T13:00:00.000Z'
    expect(scheduleOf(draftOf(saved), saved, now)).toEqual({ at: saved, problem: null })
  })
})
