import type { Hono } from 'hono'
import type { AuthEnv } from '../../../../src/auth/middleware.js'

let devApi: Promise<Hono<AuthEnv>> | undefined

async function createDevApi(): Promise<Hono<AuthEnv>> {
  const [{ Hono }, { createOrgApi }, people, office, store, source, session, calendar, holds] =
    await Promise.all([
      import('hono'),
      import('../../../../src/org/api.js'),
      import('../../../../src/org/fixtures.js'),
      import('../../../../src/org/office-fixtures.js'),
      import('../../../../src/org/plan-store.js'),
      import('../../../../src/org/source.js'),
      import('../../session/fixture-session.js'),
      import('../../../../src/org/room-calendar.js'),
      import('../../../../src/org/room-holds.js'),
    ])
  const { exampleOrg, examplePeopleIds } = people
  const fromNow = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString()
  const roomCalendar = calendar.inMemoryRoomCalendar({
    [office.exampleRoomCalendarId(3, 1)]: [{ startsAt: fromNow(-20), endsAt: fromNow(40) }],
    [office.exampleRoomCalendarId(4, 3)]: [{ startsAt: fromNow(200), endsAt: fromNow(230) }],
  })
  const roomHolds = holds.inMemoryRoomHolds()
  const bookings = [
    { key: 'nina', floor: 4, room: 1, from: -20, to: 40 },
    { key: 'marta', floor: 4, room: 1, from: 60, to: 90 },
    { key: 'hugo', floor: 4, room: 3, from: 95, to: 155 },
  ]
  for (const { key, floor, room, from, to } of bookings) {
    const person = exampleOrg.people.find(({ id }) => id === examplePeopleIds[key])
    if (!person) continue
    const roomId = office.exampleRoomId(floor, room)
    const slot = { startsAt: fromNow(from), endsAt: fromNow(to) }
    const event = await roomCalendar.create(person.workEmail, {
      ...slot,
      roomId,
      roomName: '',
      calendarId: office.exampleRoomCalendarId(floor, room),
      title: 'Reunião',
    })
    await roomHolds.keep({ ...slot, eventId: event.id, roomId, personId: person.id })
  }
  const app = new Hono<AuthEnv>()
  app.use('*', async (c, next) => {
    c.set('viewer', {
      personId: session.fixtureSession.person.id,
      roles: session.fixtureSession.roles,
    })
    await next()
  })
  app.route(
    '/',
    createOrgApi({
      source: source.inMemoryOrgSource(exampleOrg),
      plans: store.inMemoryOfficePlans(office.exampleOfficePlan),
      roomCalendar,
      roomHolds,
    }),
  )
  return app
}

export function devOfficeRequest(path: string, init?: RequestInit): Promise<Response> {
  devApi ??= createDevApi()
  return devApi.then((app) => app.request(path, init))
}

export async function devAwareFetch(input: string, init?: RequestInit): Promise<Response> {
  try {
    const response = await fetch(input, init)
    if (response.status < 500) return response
  } catch {}
  return devOfficeRequest(input.replace(/^\/api\/org/, ''), init)
}
