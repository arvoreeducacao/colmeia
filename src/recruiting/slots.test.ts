import { describe, expect, it } from 'vitest'
import { createFakeCalendar, createFakeMessenger } from './ports.js'
import { freeSlots } from './slots.js'

describe('free interview slots', () => {
  it('skips busy time, weekends and hours outside the working day in local time', () => {
    const slots = freeSlots({
      from: new Date('2026-12-18T20:30:00Z'),
      days: 5,
      durationMinutes: 60,
      busy: [{ start: '2026-12-21T12:00:00Z', end: '2026-12-21T13:30:00Z' }],
    })
    expect(slots).toEqual([
      { startsAt: '2026-12-21T13:30:00.000Z', endsAt: '2026-12-21T14:30:00.000Z' },
      { startsAt: '2026-12-21T14:00:00.000Z', endsAt: '2026-12-21T15:00:00.000Z' },
      { startsAt: '2026-12-21T14:30:00.000Z', endsAt: '2026-12-21T15:30:00.000Z' },
    ])
  })

  it('starts after the given time on the same day and stops before the day ends', () => {
    const slots = freeSlots({
      from: new Date('2026-12-16T19:40:00Z'),
      days: 1,
      durationMinutes: 60,
      limit: 5,
    })
    expect(slots.map((slot) => slot.startsAt)).toEqual(['2026-12-16T20:00:00.000Z'])
  })
})

describe('fake ports', () => {
  it('books events into the agenda of the attendees', async () => {
    const calendar = createFakeCalendar({
      a: [{ start: '2026-12-21T12:00:00Z', end: '2026-12-21T13:00:00Z' }],
    })
    await calendar.createEvent({
      title: 't',
      organizerPersonId: 'a',
      description: 'd',
      startsAt: '2026-12-21T15:00:00Z',
      endsAt: '2026-12-21T16:00:00Z',
      attendeePersonIds: ['a', 'b'],
      guestEmails: ['c@example.com'],
    })
    expect(await calendar.busy(['b'], '2026-12-21T00:00:00Z', '2026-12-22T00:00:00Z')).toEqual([
      { start: '2026-12-21T15:00:00Z', end: '2026-12-21T16:00:00Z' },
    ])
    expect(await calendar.busy(['a'], '2026-12-22T00:00:00Z', '2026-12-23T00:00:00Z')).toEqual([])
    const messenger = createFakeMessenger()
    expect(await messenger.send({ channel: 'email', to: 'c@example.com', body: 'oi' })).toEqual({
      externalId: 'fake-message-1',
    })
  })
})
