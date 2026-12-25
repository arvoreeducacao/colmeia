import { Hono } from 'hono'
import { describe, expect, it, vi } from 'vitest'
import type { AuthEnv } from '../auth/middleware.js'
import { createOrgApi } from './api.js'
import { exampleOrg, examplePeopleIds } from './fixtures.js'
import { exampleOfficePlan, exampleRoomCalendarId, exampleRoomId } from './office-fixtures.js'
import { inMemoryOfficePlans } from './plan-store.js'
import { type RoomBooking, roomAgendasSchema, roomBookingSchema, roomBookingsSchema } from './room-booking.js'
import { inMemoryRoomCalendar, type RoomCalendar } from './room-calendar.js'
import { inMemoryRoomHolds, type RoomHoldStore } from './room-holds.js'
import { inMemoryOrgSource } from './source.js'

const exampleEmail = (key: string) =>
  exampleOrg.people.find((person) => person.id === examplePeopleIds[key])?.workEmail as string
const room = exampleRoomId(4, 1)
const roomCalendarId = exampleRoomCalendarId(4, 1)
const roomWithoutCalendar = exampleRoomId(4, 2)
const at = (time: string, date = '2026-12-15') => `${date}T${time}:00.000Z`

function setup({
  calendar = inMemoryRoomCalendar({
    [roomCalendarId]: [{ startsAt: at('17:00'), endsAt: at('18:00') }],
  }),
  holds = inMemoryRoomHolds(),
  now = at('13:00'),
}: {
  calendar?: RoomCalendar | null
  holds?: RoomHoldStore
  now?: string
} = {}) {
  let clock = now
  const as = (key: string) => {
    const app = new Hono<AuthEnv>()
    app.use('*', async (c, next) => {
      c.set('viewer', { personId: examplePeopleIds[key] as string, roles: ['employee'] })
      await next()
    })
    app.route(
      '/',
      createOrgApi({
        source: inMemoryOrgSource(exampleOrg),
        plans: inMemoryOfficePlans(exampleOfficePlan),
        roomCalendar: calendar,
        roomHolds: holds,
        today: () => '2026-12-15',
        now: () => new Date(clock),
      }),
    )
    return app
  }
  return {
    as,
    passTo: (next: string) => {
      clock = next
    },
  }
}

const send = (api: Hono<AuthEnv>, method: string, path: string, body?: unknown) =>
  api.request(path, {
    method,
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })

const book = (api: Hono<AuthEnv>, from: string, to: string, roomId = room) =>
  send(api, 'POST', `/office/rooms/${roomId}/bookings`, { title: 'Planejamento', startsAt: from, endsAt: to })

async function booked(response: Response): Promise<RoomBooking> {
  const body = (await response.json()) as { booking: unknown }
  return roomBookingSchema.parse(body.booking)
}

async function mine(api: Hono<AuthEnv>): Promise<RoomBooking[]> {
  return roomBookingsSchema.parse(await (await api.request('/office/bookings')).json()).bookings
}

async function agendaOf(api: Hono<AuthEnv>, date = '2026-12-15') {
  const agendas = roomAgendasSchema.parse(await (await api.request(`/office/rooms?date=${date}`)).json())
  return agendas.rooms.find((agenda) => agenda.roomId === room)
}

const busyIn = async (api: Hono<AuthEnv>, date?: string) => (await agendaOf(api, date))?.busy

describe('room agendas', () => {
  it('shows when each room with a calendar is taken and leaves the others out', async () => {
    const { as } = setup()
    const agendas = roomAgendasSchema.parse(await (await as('diego').request('/office/rooms')).json())
    expect(agendas.date).toBe('2026-12-15')
    expect(agendas.rooms.map((agenda) => agenda.roomId)).not.toContain(roomWithoutCalendar)
    const agenda = agendas.rooms.find((candidate) => candidate.roomId === room)
    expect(agenda?.busy).toEqual([{ startsAt: at('17:00'), endsAt: at('18:00') }])
    expect(agenda?.calendarUrl).toContain('dates=20261215%2F20261215')
  })

  it('starts the day in the office time zone', async () => {
    const { as } = setup({ now: at('01:30', '2026-12-16') })
    const agendas = roomAgendasSchema.parse(await (await as('diego').request('/office/rooms')).json())
    expect(agendas.date).toBe('2026-12-15')
  })

  it.each([['2026-12-14'], ['2027-01-16'], ['tomorrow']])('refuses the day %s', async (date) => {
    const { as } = setup()
    expect((await as('diego').request(`/office/rooms?date=${date}`)).status).toBe(400)
  })

  it('has no room to book while the calendar is off', async () => {
    const { as } = setup({ calendar: null })
    const agendas = roomAgendasSchema.parse(await (await as('diego').request('/office/rooms')).json())
    expect(agendas.rooms).toEqual([])
    expect(await mine(as('diego'))).toEqual([])
    expect((await book(as('diego'), at('14:00'), at('15:00'))).status).toBe(409)
  })

  it('says it could not read the agenda instead of showing the room as free', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const calendar = inMemoryRoomCalendar()
    const { as } = setup({ calendar: { ...calendar, busy: () => Promise.reject(new Error('down')) } })
    expect(await busyIn(as('diego'))).toBeNull()
    const answer = await book(as('diego'), at('14:00'), at('15:00'))
    expect(answer.status).toBe(502)
    expect(await answer.json()).toEqual({ error: 'calendar_unavailable' })
    expect(calendar.events()).toEqual([])
  })
})

describe('booking a room', () => {
  it('books a free time and shows it to everyone right away', async () => {
    const { as } = setup()
    const api = as('diego')
    expect(await busyIn(api)).toHaveLength(1)
    const response = await book(api, at('14:00'), at('15:00'))
    expect(response.status).toBe(201)
    expect(await booked(response)).toMatchObject({
      roomId: room,
      roomName: 'Favo',
      title: 'Planejamento',
      startsAt: at('14:00'),
      endsAt: at('15:00'),
      answer: 'accepted',
    })
    expect(await busyIn(api)).toHaveLength(2)
    expect(await mine(api)).toHaveLength(1)
  })

  it('books back to back but never over another meeting', async () => {
    const { as } = setup()
    expect((await book(as('diego'), at('16:00'), at('17:00'))).status).toBe(201)
    const answer = await book(as('diego'), at('17:30'), at('18:30'))
    expect(answer.status).toBe(409)
    expect(await answer.json()).toEqual({ error: 'room_busy' })
  })

  it.each([
    ['in the past', at('11:00'), at('12:00')],
    ['too short', at('14:00'), at('14:04')],
    ['too long', at('19:00'), at('23:30')],
    ['backwards', at('15:00'), at('14:00')],
    ['too far ahead', at('14:00', '2027-02-10'), at('15:00', '2027-02-10')],
  ])('refuses a time %s', async (_case, from, to) => {
    const { as } = setup()
    const answer = await book(as('diego'), from, to)
    expect(answer.status).toBe(422)
    expect(await answer.json()).toEqual({ error: 'invalid_time' })
  })

  it('accepts a meeting that started a few minutes ago', async () => {
    const { as } = setup({ now: at('14:04') })
    expect((await book(as('diego'), at('14:00'), at('14:30'))).status).toBe(201)
  })

  it('refuses a room that is not in the plan or has no calendar', async () => {
    const { as } = setup()
    expect((await book(as('diego'), at('14:00'), at('15:00'), exampleRoomId(9, 9))).status).toBe(404)
    const answer = await book(as('diego'), at('14:00'), at('15:00'), roomWithoutCalendar)
    expect(answer.status).toBe(409)
    expect(await answer.json()).toEqual({ error: 'room_without_calendar' })
  })

  it('refuses a body that names anyone or anything else', async () => {
    const { as } = setup()
    const answer = await send(as('diego'), 'POST', `/office/rooms/${room}/bookings`, {
      title: 'Planejamento',
      startsAt: at('14:00'),
      endsAt: at('15:00'),
      organizerEmail: 'someone@example.com',
    })
    expect(answer.status).toBe(400)
  })

  it('takes the meeting back when the room declines it', async () => {
    const calendar = inMemoryRoomCalendar()
    const { as } = setup({
      calendar: {
        ...calendar,
        find: async (email, id) => {
          const event = await calendar.find(email, id)
          return event && { ...event, answers: { [roomCalendarId]: 'declined' } }
        },
      },
    })
    const answer = await book(as('diego'), at('14:00'), at('15:00'))
    expect(answer.status).toBe(409)
    expect(calendar.events()).toEqual([])
  })
})

describe('who booked a room', () => {
  const diego = { id: examplePeopleIds.diego, name: 'Diego Farias' }

  it('shows the person to everyone, never the subject of the meeting', async () => {
    const { as } = setup()
    await book(as('diego'), at('14:00'), at('15:00'))
    const answer = await as('nina').request('/office/rooms')
    expect(await answer.clone().text()).not.toContain('Planejamento')
    const agenda = roomAgendasSchema.parse(await answer.json()).rooms.find(({ roomId }) => roomId === room)
    expect(agenda?.holders).toEqual([{ startsAt: at('14:00'), endsAt: at('15:00'), person: diego }])
    expect(agenda?.busy).toHaveLength(2)
  })

  it('follows a booking that moves and one that ends', async () => {
    const { as } = setup()
    const { id } = await booked(await book(as('diego'), at('14:00'), at('15:00')))
    await send(as('diego'), 'PATCH', `/office/bookings/${id}`, { endsAt: at('15:30') })
    expect((await agendaOf(as('nina')))?.holders).toMatchObject([{ endsAt: at('15:30') }])
    await send(as('diego'), 'DELETE', `/office/bookings/${id}`)
    expect((await agendaOf(as('nina')))?.holders).toEqual([])
  })

  it('forgets the person when the meeting was removed in the calendar itself', async () => {
    const calendar = inMemoryRoomCalendar()
    const { as } = setup({ calendar })
    const { id } = await booked(await book(as('diego'), at('14:00'), at('15:00')))
    await calendar.remove(calendar.events()[0]?.email as string, id, false)
    expect((await agendaOf(as('nina')))?.holders).toEqual([])
  })

  it('leaves out who is no longer in the company', async () => {
    const calendar = inMemoryRoomCalendar()
    const holds = inMemoryRoomHolds()
    const { as } = setup({ calendar, holds })
    const slot = { roomId: room, startsAt: at('14:00'), endsAt: at('15:00') }
    const { id } = await calendar.create('left@example.com', {
      ...slot,
      roomName: 'Favo',
      calendarId: roomCalendarId,
      title: 'Planejamento',
    })
    await holds.keep({ ...slot, eventId: id, personId: 'someone-who-left' })
    expect(await agendaOf(as('nina'))).toMatchObject({ busy: [{}], holders: [] })
  })

  it('still books and shows the agenda when it cannot tell who booked', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const down = () => Promise.reject(new Error('down'))
    const { as } = setup({ holds: { keep: down, drop: down, dropEndedBefore: down, between: down } })
    expect((await book(as('diego'), at('14:00'), at('15:00'))).status).toBe(201)
    const agenda = await agendaOf(as('nina'))
    expect(agenda?.busy).toHaveLength(2)
    expect(agenda?.holders).toEqual([{ startsAt: at('14:00'), endsAt: at('15:00'), person: diego }])
  })

  describe('in google calendar itself', () => {
    const inGoogle = (from: string, to: string, email = exampleEmail('diego')) =>
      inMemoryRoomCalendar({ [roomCalendarId]: [{ startsAt: at(from), endsAt: at(to), email }] })

    it('shows the person by their work e-mail', async () => {
      const { as } = setup({ calendar: inGoogle('14:00', '15:00', exampleEmail('diego').toUpperCase()) })
      expect((await agendaOf(as('nina')))?.holders).toEqual([
        { startsAt: at('14:00'), endsAt: at('15:00'), person: diego },
      ])
    })

    it('shows the room as taken without a person when the organizer is not from the company', async () => {
      const { as } = setup({ calendar: inGoogle('14:00', '15:00', 'guest@example.org') })
      expect(await agendaOf(as('nina'))).toMatchObject({ busy: [{}], holders: [] })
    })

    it('keeps the bookings of the day in order', async () => {
      const { as } = setup({ calendar: inGoogle('14:00', '15:00') })
      await book(as('nina'), at('13:30'), at('14:00'))
      const holders = (await agendaOf(as('nina')))?.holders
      expect(holders?.map(({ person }) => person.id)).toEqual([examplePeopleIds.nina, examplePeopleIds.diego])
    })

    it('keeps what was booked here when the calendars of the rooms do not answer', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {})
      const calendar = {
        ...inMemoryRoomCalendar(),
        organizers: () => Promise.reject(new Error('down')),
      }
      const { as } = setup({ calendar })
      await book(as('diego'), at('14:00'), at('15:00'))
      expect((await agendaOf(as('nina')))?.holders).toMatchObject([{ person: diego }])
    })
  })
})

describe('my bookings', () => {
  it('changes the title and stretches the time over its own slot', async () => {
    const { as } = setup()
    const api = as('diego')
    const { id } = await booked(await book(api, at('14:00'), at('15:00')))
    const answer = await send(api, 'PATCH', `/office/bookings/${id}`, {
      title: 'Retrospectiva',
      endsAt: at('15:15'),
    })
    expect(answer.status).toBe(200)
    expect(await booked(answer)).toMatchObject({ title: 'Retrospectiva', endsAt: at('15:15') })
    expect(await mine(api)).toMatchObject([{ title: 'Retrospectiva', endsAt: at('15:15') }])
  })

  it('keeps the old time when the new one is taken', async () => {
    const { as } = setup()
    const api = as('diego')
    const { id } = await booked(await book(api, at('16:00'), at('17:00')))
    const answer = await send(api, 'PATCH', `/office/bookings/${id}`, { endsAt: at('17:15') })
    expect(answer.status).toBe(409)
    expect(await mine(api)).toMatchObject([{ endsAt: at('17:00') }])
  })

  it('cancels a meeting that did not start', async () => {
    const { as } = setup()
    const api = as('diego')
    const { id } = await booked(await book(api, at('14:00'), at('15:00')))
    expect((await send(api, 'DELETE', `/office/bookings/${id}`)).status).toBe(204)
    expect(await mine(api)).toEqual([])
    expect(await busyIn(api)).toHaveLength(1)
  })

  it('asks the calendar again soon after a change, because it takes a moment to free the room', async () => {
    const calendar = inMemoryRoomCalendar()
    const taken = [{ startsAt: at('14:00'), endsAt: at('15:00') }]
    let late = false
    const { as, passTo } = setup({
      calendar: {
        ...calendar,
        busy: async (...query) => (late ? new Map([[roomCalendarId, taken]]) : calendar.busy(...query)),
      },
    })
    const api = as('diego')
    const { id } = await booked(await book(api, at('14:00'), at('15:00')))
    late = true
    await send(api, 'DELETE', `/office/bookings/${id}`)
    expect(await busyIn(api)).toEqual(taken)
    late = false
    passTo('2026-12-15T13:00:03.000Z')
    expect(await busyIn(api)).toEqual([])
  })

  it('ends a running meeting now, so the room is free and the history stays', async () => {
    const calendar = inMemoryRoomCalendar()
    const { as, passTo } = setup({ calendar })
    const api = as('diego')
    const { id } = await booked(await book(api, at('14:00'), at('15:00')))
    passTo('2026-12-15T14:20:40.000Z')
    expect((await send(api, 'DELETE', `/office/bookings/${id}`)).status).toBe(204)
    expect(calendar.events()).toMatchObject([{ startsAt: at('14:00'), endsAt: at('14:20') }])
    expect((await send(api, 'DELETE', `/office/bookings/${id}`)).status).toBe(404)
  })

  it('keeps the booking of one person out of reach of another', async () => {
    const calendar = inMemoryRoomCalendar()
    const { as } = setup({ calendar })
    const { id } = await booked(await book(as('diego'), at('14:00'), at('15:00')))
    const other = Object.keys(examplePeopleIds).find((key) => key !== 'diego') as string
    expect(await mine(as(other))).toEqual([])
    expect((await send(as(other), 'DELETE', `/office/bookings/${id}`)).status).toBe(404)
    expect((await send(as(other), 'PATCH', `/office/bookings/${id}`, { title: 'Minha' })).status).toBe(404)
    expect(calendar.events()).toHaveLength(1)
  })
})
