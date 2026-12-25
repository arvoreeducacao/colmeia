import { Hono } from 'hono'
import type { z } from 'zod'
import type { AuthEnv } from '../auth/middleware.js'
import { asSeenBy } from '../core/leave.js'
import type { Person } from '../core/types.js'
import { buildOrgChart, isPresent } from './chart.js'
import { myDeskRequestSchema, occupantsFrom } from './my-desk.js'
import { buildOfficeMap, deskOf, type OfficeMap } from './office.js'
import { canEditOfficePlan, layoutPlan, officePlanSchema, seatedPersonIds } from './plan.js'
import type { OfficePlanRepository } from './plan-store.js'
import { createRoomBookingApi } from './room-booking-api.js'
import { createRoomBookings } from './room-bookings.js'
import type { RoomCalendar } from './room-calendar.js'
import { inMemoryRoomHolds, type RoomHoldStore } from './room-holds.js'
import type { OrgSource } from './source.js'

export type OrgApiDeps = {
  source: OrgSource
  plans: OfficePlanRepository
  roomCalendar?: RoomCalendar | null
  roomHolds?: RoomHoldStore
  timeZone?: string
  today?: () => string
  now?: () => Date
}

const utcToday = () => new Date().toISOString().slice(0, 10)

const issuesOf = (error: z.ZodError) =>
  error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message }))

export function createOrgApi({
  source,
  plans,
  roomCalendar = null,
  roomHolds = inMemoryRoomHolds(),
  timeZone = 'America/Sao_Paulo',
  today = utcToday,
  now,
}: OrgApiDeps): Hono<AuthEnv> {
  const app = new Hono<AuthEnv>()
  const present = async () => {
    const day = today()
    return (await source.listPeople())
      .filter((person) => isPresent(person, day))
      .map(({ id, name, workEmail }) => ({ id, name, email: workEmail }))
  }
  const bookings = createRoomBookings({
    calendar: roomCalendar,
    rooms: async () => (await plans.read()).floors.flatMap((floor) => floor.rooms),
    holds: roomHolds,
    present,
    timeZone,
    now,
  })

  const officeMap = async (people: Person[], day: string): Promise<OfficeMap> => {
    const [teams, plan] = await Promise.all([source.listTeams(), plans.read()])
    return buildOfficeMap({ ...layoutPlan(plan), people, teams, today: day })
  }

  app.get('/chart', async (c) => {
    const [people, teams, positions] = await Promise.all([
      source.listPeople(),
      source.listTeams(),
      source.listPositions(),
    ])
    return c.json(
      buildOrgChart({ people: asSeenBy(c.get('viewer'), people), teams, positions, today: today() }),
    )
  })
  app.get('/office', async (c) => c.json(await officeMap(await source.listPeople(), today())))
  app.get('/office/plan', async (c) => c.json(await plans.read()))
  app.put('/office/plan', async (c) => {
    const viewer = c.get('viewer')
    if (!canEditOfficePlan(viewer.roles)) return c.json({ error: 'forbidden' }, 403)
    const parsed = officePlanSchema.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return c.json({ error: 'invalid_plan', issues: issuesOf(parsed.error) }, 400)
    const known = new Set((await source.listPeople()).map((person) => person.id))
    const unknown = seatedPersonIds(parsed.data).filter((personId) => !known.has(personId))
    if (unknown.length > 0) return c.json({ error: 'unknown_people', personIds: unknown }, 422)
    const result = await plans.save(parsed.data, viewer.personId)
    if (result.status === 'stale') return c.json({ error: 'stale_plan', revision: result.revision }, 409)
    return c.json(result.plan)
  })
  app.put('/office/my-desk', async (c) => {
    const { personId } = c.get('viewer')
    const parsed = myDeskRequestSchema.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return c.json({ error: 'invalid_request', issues: issuesOf(parsed.error) }, 400)
    const day = today()
    const people = await source.listPeople()
    const viewer = people.find((person) => person.id === personId)
    if (!viewer || !isPresent(viewer, day)) return c.json({ error: 'not_present' }, 403)
    const result = await plans.seat({
      personId,
      deskId: parsed.data.deskId,
      occupantOf: occupantsFrom(people, day),
    })
    const office = await officeMap(people, day)
    if (result.status === 'seated') return c.json({ deskId: deskOf(office, personId)?.id ?? null, office })
    return c.json({ error: result.status, office }, result.status === 'unknown_desk' ? 404 : 409)
  })
  app.route('/office', createRoomBookingApi({ bookings, present }))
  return app
}
