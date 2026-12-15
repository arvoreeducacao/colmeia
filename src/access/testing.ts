import { EventEmitter } from 'node:events'
import { Hono } from 'hono'
import type { AuthEnv } from '../auth/middleware.js'
import type { Person, Position, TimelineEvent, Viewer } from '../core/types.js'
import type { AccessPeopleSource, NewTimelineEvent, TimelineWriter } from './ports.js'

export const ids = {
  peopleLead: '00000000-0000-4000-8000-000000000001',
  ana: '00000000-0000-4000-8000-000000000002',
  bruno: '00000000-0000-4000-8000-000000000003',
  gustavo: '00000000-0000-4000-8000-000000000004',
  rafael: '00000000-0000-4000-8000-000000000005',
  sdr: '00000000-0000-4000-8000-0000000000a1',
  support: '00000000-0000-4000-8000-0000000000a2',
  data: '00000000-0000-4000-8000-0000000000a3',
}

export const positions: Position[] = [
  { id: ids.sdr, title: 'SDR', level: null, track: 'individual' },
  { id: ids.support, title: 'Atendimento', level: null, track: 'individual' },
  { id: ids.data, title: 'Dados', level: null, track: 'individual' },
]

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

export function memoryPeople(people: Person[]): AccessPeopleSource & { people: Person[] } {
  return { people, listPeople: async () => people, listPositions: async () => positions }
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

export const changes = () => new EventEmitter<{ [key: string]: [Person] }>()

export const peopleTeam: Viewer = { personId: ids.peopleLead, roles: ['employee', 'people_team'] }
export const employee: Viewer = { personId: ids.bruno, roles: ['employee'] }

export function asViewer(routes: Hono<AuthEnv>, viewer: Viewer | undefined): Hono<AuthEnv> {
  const app = new Hono<AuthEnv>()
  app.use('*', async (c, next) => {
    if (!viewer) return c.json({ error: 'unauthenticated' }, 401)
    c.set('viewer', viewer)
    await next()
  })
  app.route('/', routes)
  return app
}
