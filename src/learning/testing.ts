import { Hono } from 'hono'
import type { AuthEnv } from '../auth/middleware.js'
import type { Person, TimelineEvent, Viewer } from '../core/types.js'
import type { Track } from './content.js'
import type { LearningPeopleSource, NewTimelineEvent, TimelineWriter } from './ports.js'

export const ids = {
  peopleLead: '00000000-0000-4000-8000-000000000001',
  ana: '00000000-0000-4000-8000-000000000002',
  bruno: '00000000-0000-4000-8000-000000000003',
  caio: '00000000-0000-4000-8000-000000000004',
  sdr: '00000000-0000-4000-8000-0000000000a1',
  sales: '00000000-0000-4000-8000-0000000000b1',
}

export const person = (id: string, name: string, overrides: Partial<Person> = {}): Person => ({
  id,
  name,
  preferredName: null,
  workEmail: `${name.toLowerCase().replaceAll(' ', '.')}@example.com`,
  positionId: null,
  teamId: null,
  leaderId: null,
  status: 'active',
  startDate: '2025-02-03',
  endDate: null,
  ...overrides,
})

export function memoryPeople(people: Person[]): LearningPeopleSource & { people: Person[] } {
  return { people, listPeople: async () => people }
}

export function memoryTimeline(): TimelineWriter & { events: TimelineEvent[] } {
  const events: TimelineEvent[] = []
  return {
    events,
    appendEvent: async (input: NewTimelineEvent) => {
      const event = { ...input, id: input.id ?? crypto.randomUUID() }
      const existing = events.find((item) => item.id === event.id)
      if (existing) return existing
      events.push(event)
      return event
    },
  }
}

const twoOptions = (id: string) => ({
  id,
  prompt: 'Golpe ou não?',
  from: null,
  body: null,
  options: [
    { id: 'right', text: 'Golpe', correct: true, feedback: 'Prazo curto.' },
    { id: 'wrong', text: 'Seguro', correct: false, feedback: null },
  ],
})

export function sampleTrack(overrides: Partial<Track> = {}): Track {
  return {
    id: 'basics',
    title: 'Básico',
    required: false,
    audience: { kind: 'everyone' },
    units: [
      {
        id: 'first',
        title: 'Primeira',
        icon: null,
        lessons: [
          { id: 'one', title: 'Um', kind: 'judge', exercises: [twoOptions('a'), twoOptions('b')] },
          { id: 'two', title: 'Dois', kind: 'choose', exercises: [twoOptions('a')] },
        ],
      },
      {
        id: 'second',
        title: 'Segunda',
        icon: 'student',
        lessons: [{ id: 'three', title: 'Três', kind: 'challenge', exercises: [twoOptions('a')] }],
      },
    ],
    ...overrides,
  }
}

export const peopleTeam: Viewer = { personId: ids.peopleLead, roles: ['employee', 'people_team'] }
export const employee: Viewer = { personId: ids.bruno, roles: ['employee'] }

export function asViewer(routes: Hono<AuthEnv>, viewer: Viewer): Hono<AuthEnv> {
  const app = new Hono<AuthEnv>()
  app.use('*', async (c, next) => {
    c.set('viewer', viewer)
    await next()
  })
  app.route('/', routes)
  return app
}
