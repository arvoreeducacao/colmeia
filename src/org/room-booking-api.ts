import { type Context, Hono } from 'hono'
import { z } from 'zod'
import type { AuthEnv } from '../auth/middleware.js'
import { isPresent } from './chart.js'
import { type BookingRefusal, bookRoomRequestSchema, changeBookingRequestSchema } from './room-booking.js'
import type { BookingResult, RoomBookings } from './room-bookings.js'
import type { OrgSource } from './source.js'

export type RoomBookingApiDeps = {
  source: Pick<OrgSource, 'listPeople'>
  bookings: RoomBookings
  today: () => string
}

const refusalStatus = {
  room_busy: 409,
  invalid_time: 422,
  unknown_room: 404,
  unknown_booking: 404,
  room_without_calendar: 409,
  not_present: 403,
  calendar_unavailable: 502,
} as const satisfies Record<BookingRefusal, number>

const bookingIdSchema = z.string().regex(/^[\w-]{1,1024}$/)

export function createRoomBookingApi({ source, bookings, today }: RoomBookingApiDeps): Hono<AuthEnv> {
  const app = new Hono<AuthEnv>()
  const refuse = (c: Context<AuthEnv>, reason: BookingRefusal) =>
    c.json({ error: reason }, refusalStatus[reason])

  const asPresent = async (c: Context<AuthEnv>, act: (email: string) => Promise<Response>) => {
    const { personId } = c.get('viewer')
    const viewer = (await source.listPeople()).find((person) => person.id === personId)
    if (!viewer || !isPresent(viewer, today())) return refuse(c, 'not_present')
    try {
      return await act(viewer.workEmail)
    } catch (error) {
      console.error('a room booking request failed', error)
      return refuse(c, 'calendar_unavailable')
    }
  }
  const answer = (c: Context<AuthEnv>, result: BookingResult, status: 200 | 201) =>
    result.status === 'refused' ? refuse(c, result.reason) : c.json({ booking: result.booking }, status)

  app.get('/rooms', (c) =>
    asPresent(c, async (email) => {
      const date = z.iso.date().optional().safeParse(c.req.query('date'))
      const agendas = date.success ? await bookings.agendas(email, date.data) : null
      return agendas ? c.json(agendas) : c.json({ error: 'invalid_request' }, 400)
    }),
  )
  app.get('/bookings', (c) => asPresent(c, async (email) => c.json({ bookings: await bookings.mine(email) })))
  app.post('/rooms/:roomId/bookings', (c) =>
    asPresent(c, async (email) => {
      const request = bookRoomRequestSchema.safeParse(await c.req.json().catch(() => null))
      if (!request.success) return c.json({ error: 'invalid_request' }, 400)
      return answer(c, await bookings.book(email, c.req.param('roomId'), request.data), 201)
    }),
  )
  app.patch('/bookings/:bookingId', (c) =>
    asPresent(c, async (email) => {
      const id = bookingIdSchema.safeParse(c.req.param('bookingId'))
      const request = changeBookingRequestSchema.safeParse(await c.req.json().catch(() => null))
      if (!id.success || !request.success) return c.json({ error: 'invalid_request' }, 400)
      return answer(c, await bookings.change(email, id.data, request.data), 200)
    }),
  )
  app.delete('/bookings/:bookingId', (c) =>
    asPresent(c, async (email) => {
      const id = bookingIdSchema.safeParse(c.req.param('bookingId'))
      if (!id.success) return c.json({ error: 'invalid_request' }, 400)
      const result = await bookings.release(email, id.data)
      return result.status === 'refused' ? refuse(c, result.reason) : c.body(null, 204)
    }),
  )
  return app
}
