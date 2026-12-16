import { describe, expect, it } from 'vitest'
import { lines, people } from './fixtures.js'
import { visibleEvents } from './timeline.js'
import type { TimelineEvent } from './types.js'

const event = (id: string, type: TimelineEvent['type'], tier: TimelineEvent['tier'], occurredAt: string) => ({
  id,
  personId: people.analyst,
  type,
  occurredAt,
  source: 'test',
  tier,
  summary: type,
  ref: null,
})

const events: TimelineEvent[] = [
  event('00000000-0000-4000-8000-0000000000a1', 'hired', 'general', '2026-01-05T12:00:00Z'),
  event('00000000-0000-4000-8000-0000000000a2', 'salary_changed', 'pay', '2026-06-01T12:00:00Z'),
  event('00000000-0000-4000-8000-0000000000a3', 'feedback_given', 'development', '2026-07-10T12:00:00Z'),
  {
    ...event('00000000-0000-4000-8000-0000000000a4', 'hired', 'general', '2026-02-01T12:00:00Z'),
    personId: people.peer,
  },
]

describe('person timeline', () => {
  it('shows the leader general and development events, newest first, without pay', () => {
    const shown = visibleEvents(
      { personId: people.manager, roles: ['employee'] },
      people.analyst,
      events,
      lines,
    )
    expect(shown.map((e) => e.type)).toEqual(['feedback_given', 'hired'])
  })

  it('shows the person everything about themselves', () => {
    const shown = visibleEvents(
      { personId: people.analyst, roles: ['employee'] },
      people.analyst,
      events,
      lines,
    )
    expect(shown).toHaveLength(3)
  })

  it('shows the people team when a development conversation happened, but not pay', () => {
    const shown = visibleEvents(
      { personId: people.peopleTeam, roles: ['employee', 'people_team'] },
      people.analyst,
      events,
      lines,
    )
    expect(shown.map((e) => e.type)).toEqual(['feedback_given', 'hired'])
  })

  it('shows a peer only general events', () => {
    const shown = visibleEvents({ personId: people.peer, roles: ['employee'] }, people.analyst, events, lines)
    expect(shown.map((e) => e.type)).toEqual(['hired'])
  })
})
