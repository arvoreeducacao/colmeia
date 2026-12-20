import { describe, expect, it } from 'vitest'
import { agendaLines } from './agenda.js'
import { lastMeetingsOf, oneOnOnesOf, withRecordings } from './calendar.js'

const event = (end: string, emails: string[], extra: Record<string, unknown> = {}) => ({
  start: { dateTime: '2027-03-01T14:00:00Z' },
  end: { dateTime: end },
  attendees: emails.map((email) => ({ email, responseStatus: 'accepted' })),
  ...extra,
})

describe('one-on-one meetings from the calendar', () => {
  it('keeps the last small meeting the leader had with each report', () => {
    const found = lastMeetingsOf(
      [
        event('2027-03-01T14:30:00Z', ['marcos@example.com', 'bruna@example.com']),
        event('2027-03-08T14:30:00Z', ['Marcos@example.com', 'Bruna@example.com']),
        event('2027-03-09T14:30:00Z', [
          'marcos@example.com',
          'caio@example.com',
          'bruna@example.com',
          'x@example.com',
        ]),
      ],
      'marcos@example.com',
      ['bruna@example.com', 'caio@example.com'],
      '2027-03-10T00:00:00.000Z',
    )
    expect(Object.fromEntries(found)).toEqual({ 'bruna@example.com': '2027-03-08T14:30:00.000Z' })
  })

  it('ignores cancelled, declined, all-day, future and leaderless events', () => {
    const found = lastMeetingsOf(
      [
        event('2027-03-02T14:30:00Z', ['marcos@example.com', 'bruna@example.com'], { status: 'cancelled' }),
        {
          ...event('2027-03-03T14:30:00Z', []),
          attendees: [
            { email: 'marcos@example.com', responseStatus: 'accepted' },
            { email: 'bruna@example.com', responseStatus: 'declined' },
          ],
        },
        { start: { date: '2027-03-04' }, end: { date: '2027-03-05' }, attendees: [] },
        event('2027-03-20T14:30:00Z', ['marcos@example.com', 'bruna@example.com']),
        event('2027-03-05T14:30:00Z', ['caio@example.com', 'bruna@example.com']),
      ],
      'marcos@example.com',
      ['bruna@example.com'],
      '2027-03-10T00:00:00.000Z',
    )
    expect(found.size).toBe(0)
  })
})

describe('the one-on-ones on the leader calendar', () => {
  it('marks each 1:1 as held, scheduled or cancelled, borrowing the people of a cancelled instance from its series', () => {
    const at = (day: string) => ({
      start: { dateTime: `2027-03-${day}T14:00:00Z` },
      end: { dateTime: `2027-03-${day}T14:30:00Z` },
    })
    const pair = [
      { email: 'Marcos@example.com', responseStatus: 'accepted' },
      { email: 'bruna@example.com', responseStatus: 'accepted' },
    ]
    const found = oneOnOnesOf(
      [
        { ...at('12'), recurringEventId: 'weekly', attendees: pair },
        { ...at('01'), recurringEventId: 'weekly', attendees: pair },
        {
          status: 'cancelled',
          recurringEventId: 'weekly',
          originalStartTime: { dateTime: '2027-03-05T14:00:00Z' },
        },
        {
          ...at('08'),
          attendees: [pair[0], { email: 'bruna@example.com', responseStatus: 'declined' }],
        },
        { ...at('09'), attendees: [...pair, { email: 'caio@example.com' }, { email: 'x@example.com' }] },
        { ...at('03'), attendees: [{ email: 'caio@example.com' }, { email: 'bruna@example.com' }] },
      ],
      'marcos@example.com',
      ['bruna@example.com'],
      '2027-03-10T00:00:00.000Z',
    )
    expect(found).toEqual([
      { email: 'bruna@example.com', startsAt: '2027-03-01T14:00:00.000Z', status: 'held' },
      { email: 'bruna@example.com', startsAt: '2027-03-05T14:00:00.000Z', status: 'cancelled' },
      { email: 'bruna@example.com', startsAt: '2027-03-08T14:00:00.000Z', status: 'cancelled' },
      { email: 'bruna@example.com', startsAt: '2027-03-12T14:00:00.000Z', status: 'scheduled' },
    ])
  })
})

describe('the suggested agenda', () => {
  it('starts from open plan actions and shared feedback', () => {
    expect(
      agendaLines({
        plan: { actionsTotal: 4, actionsDone: 1, nextDueOn: '2027-04-10' },
        sharedFeedback: 2,
      }),
    ).toEqual([
      'PDI: 3 de 4 ações abertas, a próxima vence em 10/04',
      '2 feedbacks recentes que a pessoa compartilhou com você',
      'Como está a carga de trabalho e o que pode ajudar',
    ])
  })

  it('suggests a plan when there is none', () => {
    expect(agendaLines({ plan: null, sharedFeedback: 0 })).toEqual([
      'PDI: ainda não há um plano ativo; vale combinar os próximos passos',
      'Como está a carga de trabalho e o que pode ajudar',
    ])
  })
})

describe('recorded one-on-ones beside the calendar', () => {
  const bruna = 'bruna@example.com'
  const caio = 'caio@example.com'
  const held = { email: bruna, startsAt: '2027-03-01T14:00:00.000Z', status: 'held' as const }

  it('adds the recording that has no calendar event, in order', () => {
    expect(
      withRecordings(
        [held],
        [
          { email: 'Caio@example.com', heldAt: '2027-03-01T14:00:00.000Z', minutes: 25 },
          { email: bruna, heldAt: '2027-02-20T14:00:00.000Z', minutes: 25 },
        ],
      ),
    ).toEqual([
      { email: bruna, startsAt: '2027-02-20T14:00:00.000Z', status: 'held', onCalendar: false },
      { ...held, onCalendar: true },
      { email: caio, startsAt: '2027-03-01T14:00:00.000Z', status: 'held', onCalendar: false },
    ])
  })

  it('counts the recording of a calendar event once, even when it starts late', () => {
    expect(
      withRecordings([held], [{ email: bruna, heldAt: '2027-03-01T14:12:00.000Z', minutes: 25 }]),
    ).toEqual([{ ...held, onCalendar: true }])
  })

  it('counts two recordings of the same conversation once', () => {
    expect(
      withRecordings(
        [],
        [
          { email: bruna, heldAt: '2027-03-01T14:30:00.000Z', minutes: 25 },
          { email: bruna, heldAt: '2027-03-01T14:00:00.000Z', minutes: 25 },
        ],
      ),
    ).toEqual([{ ...held, onCalendar: false }])
  })

  it('keeps two conversations of the same day apart', () => {
    const found = withRecordings(
      [held],
      [
        { email: bruna, heldAt: '2027-03-01T14:02:00.000Z', minutes: 25 },
        { email: bruna, heldAt: '2027-03-01T15:30:00.000Z', minutes: 25 },
        { email: caio, heldAt: '2027-03-01T10:00:00.000Z', minutes: null },
        { email: caio, heldAt: '2027-03-01T11:30:00.000Z', minutes: null },
      ],
    )
    expect(found.map((item) => [item.email, item.startsAt, item.onCalendar])).toEqual([
      [caio, '2027-03-01T10:00:00.000Z', false],
      [caio, '2027-03-01T11:30:00.000Z', false],
      [bruna, '2027-03-01T14:00:00.000Z', true],
      [bruna, '2027-03-01T15:30:00.000Z', false],
    ])
  })

  it('marks as held the cancelled event closest to the recording', () => {
    const early = { email: bruna, startsAt: '2027-03-01T13:30:00.000Z', status: 'cancelled' as const }
    const near = { ...early, startsAt: '2027-03-01T14:00:00.000Z' }
    expect(
      withRecordings([early, near], [{ email: bruna, heldAt: '2027-03-01T14:05:00.000Z', minutes: 25 }]).map(
        (item) => item.status,
      ),
    ).toEqual(['cancelled', 'held'])
  })

  it('turns a cancelled event that was recorded into a held one', () => {
    expect(
      withRecordings(
        [{ ...held, status: 'cancelled' }],
        [{ email: bruna, heldAt: '2027-03-01T14:05:00.000Z', minutes: 25 }],
      ),
    ).toEqual([{ ...held, onCalendar: true }])
  })
})
