import { describe, expect, it } from 'vitest'
import { agendaLines } from './agenda.js'
import { lastMeetingsOf } from './calendar.js'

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

describe('the suggested agenda', () => {
  it('starts from open plan actions and the goals at risk', () => {
    expect(
      agendaLines({
        plan: { actionsTotal: 4, actionsDone: 1, nextDueOn: '2027-04-10' },
        goals: [
          { title: 'Lançar o app', progress: 60, confidence: 'on_track' },
          { title: 'Reduzir chamados', progress: 20, confidence: 'off_track' },
          { title: 'Treinar o time', progress: 10, confidence: 'at_risk' },
        ],
        sharedFeedback: 2,
      }),
    ).toEqual([
      'PDI: 3 de 4 ações abertas, a próxima vence em 10/04',
      'Meta "Reduzir chamados": 20%, fora do rumo',
      'Meta "Treinar o time": 10%, em risco',
      '2 feedbacks recentes que a pessoa compartilhou com você',
      'Como está a carga de trabalho e o que pode ajudar',
    ])
  })

  it('suggests a plan when there is none', () => {
    expect(agendaLines({ plan: null, goals: [], sharedFeedback: 0 })).toEqual([
      'PDI: ainda não há um plano ativo; vale combinar os próximos passos',
      'Como está a carga de trabalho e o que pode ajudar',
    ])
  })
})
