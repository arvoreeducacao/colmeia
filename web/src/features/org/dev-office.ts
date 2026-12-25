import type { Hono } from 'hono'
import type { AuthEnv } from '../../../../src/auth/middleware.js'

let devApi: Promise<Hono<AuthEnv>> | undefined

async function createDevApi(): Promise<Hono<AuthEnv>> {
  const [{ Hono }, { createOrgApi }, { exampleOrg }, office, store, source, session, calendar] =
    await Promise.all([
      import('hono'),
      import('../../../../src/org/api.js'),
      import('../../../../src/org/fixtures.js'),
      import('../../../../src/org/office-fixtures.js'),
      import('../../../../src/org/plan-store.js'),
      import('../../../../src/org/source.js'),
      import('../../session/fixture-session.js'),
      import('../../../../src/org/room-calendar.js'),
    ])
  const fromNow = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString()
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
      roomCalendar: calendar.inMemoryRoomCalendar({
        [office.exampleRoomCalendarId(4, 1)]: [{ startsAt: fromNow(-20), endsAt: fromNow(40) }],
        [office.exampleRoomCalendarId(4, 3)]: [
          { startsAt: fromNow(95), endsAt: fromNow(155) },
          { startsAt: fromNow(200), endsAt: fromNow(230) },
        ],
      }),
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
