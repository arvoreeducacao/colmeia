import { describe, expect, it } from 'vitest'
import { reminderIsDue } from './reminder.js'

const zone = 'America/Sao_Paulo'
const at = (text: string) => new Date(`${text}:00-03:00`)
const due = (asked: string, now: string, remindedOn: string | null = null, off: string[] = []) =>
  reminderIsDue({ askedAt: at(asked), remindedOn }, at(now), zone, off)

describe('the reminder of an exit request without an answer', () => {
  it('waits one business day', () => {
    expect(due('2027-01-11T15:00', '2027-01-11T17:00')).toBe(false)
    expect(due('2027-01-11T15:00', '2027-01-12T14:55')).toBe(false)
    expect(due('2027-01-11T15:00', '2027-01-12T15:00')).toBe(true)
    expect(due('2027-01-11T21:00', '2027-01-12T17:59')).toBe(false)
    expect(due('2027-01-11T21:00', '2027-01-13T09:00')).toBe(true)
  })

  it('jumps weekends, holidays and the hours nobody works', () => {
    expect(due('2027-01-15T10:00', '2027-01-16T10:00')).toBe(false)
    expect(due('2027-01-15T10:00', '2027-01-18T10:00')).toBe(true)
    expect(due('2027-01-16T10:00', '2027-01-18T17:00')).toBe(false)
    expect(due('2027-01-16T10:00', '2027-01-19T09:00')).toBe(true)
    expect(due('2027-04-20T10:00', '2027-04-21T10:00')).toBe(false)
    expect(due('2027-01-11T10:00', '2027-01-12T10:00', null, ['2027-01-12'])).toBe(false)
    expect(due('2027-01-11T10:00', '2027-01-12T19:00')).toBe(false)
  })

  it('comes back once per business day', () => {
    expect(due('2027-01-11T10:00', '2027-01-12T16:00', '2027-01-12')).toBe(false)
    expect(due('2027-01-11T10:00', '2027-01-13T09:00', '2027-01-12')).toBe(true)
  })
})
