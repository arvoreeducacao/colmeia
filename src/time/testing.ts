import { Hono } from 'hono'
import type { AuthEnv } from '../auth/middleware.js'
import type { ReportingLines } from '../core/org.js'
import type { Person, TimelineEvent, Viewer } from '../core/types.js'
import type { NewTimelineEvent, PeopleDirectory, TimelineWriter } from './ports.js'

export const testPerson = (
  id: string,
  name: string,
  leaderId: string | null,
  overrides: Partial<Person> = {},
): Person => ({
  id,
  name,
  preferredName: null,
  workEmail: `${name.toLowerCase().replaceAll(' ', '.')}@example.com`,
  positionId: null,
  teamId: null,
  leaderId,
  status: 'active',
  startDate: '2026-01-05',
  endDate: null,
  ...overrides,
})

export function memoryPeople(people: Person[]): PeopleDirectory {
  return {
    listPeople: async (filter = {}) => people.filter((p) => !filter.teamId || p.teamId === filter.teamId),
    reportingLines: async (): Promise<ReportingLines> => new Map(people.map((p) => [p.id, p.leaderId])),
  }
}

export function memoryTimeline(): TimelineWriter & { events: TimelineEvent[] } {
  const events: TimelineEvent[] = []
  return {
    events,
    appendEvent: async (input: NewTimelineEvent) => {
      const event = { ...input, id: input.id ?? crypto.randomUUID() }
      const existing = events.find((e) => e.id === event.id)
      if (existing) return existing
      events.push(event)
      return event
    },
  }
}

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
