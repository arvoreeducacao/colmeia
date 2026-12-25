import { localDate, zonedTime } from '../admission/time.js'
import type { PlanRoom } from './plan.js'
import {
  type BookingRefusal,
  type BookRoomRequest,
  bookingDaysAhead,
  type ChangeBookingRequest,
  isBookableTime,
  overlaps,
  type RoomAgenda,
  type RoomAgendas,
  type RoomBooking,
  type RoomSlot,
  withoutSlot,
} from './room-booking.js'
import type { RoomCalendar, RoomEvent } from './room-calendar.js'

const AGENDA_TTL_MS = 20_000
const AGENDA_CACHE_LIMIT = 64
const ANSWER_TRIES = 5
const ANSWER_WAIT_MS = 600
const DAY_MS = 24 * 60 * 60_000
const MINUTE_MS = 60_000

type Refused = { status: 'refused'; reason: BookingRefusal }
export type BookingResult = { status: 'booked'; booking: RoomBooking } | Refused
export type ReleaseResult = { status: 'released' } | Refused

export type RoomBookings = {
  agendas(email: string, date?: string): Promise<RoomAgendas | null>
  mine(email: string): Promise<RoomBooking[]>
  book(email: string, roomId: string, request: BookRoomRequest): Promise<BookingResult>
  change(email: string, bookingId: string, request: ChangeBookingRequest): Promise<BookingResult>
  release(email: string, bookingId: string): Promise<ReleaseResult>
}

export type RoomBookingsDeps = {
  calendar: RoomCalendar | null
  rooms: () => Promise<PlanRoom[]>
  timeZone: string
  now?: () => Date
  sleep?: (ms: number) => Promise<void>
}

type BookableRoom = PlanRoom & { calendarId: string }

const refused = (reason: BookingRefusal): Refused => ({ status: 'refused', reason })

const isBookable = (room: PlanRoom): room is BookableRoom => room.calendarId !== null

export function dayAfter(date: string): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + DAY_MS).toISOString().slice(0, 10)
}

export function roomDayUrl(calendarId: string, date: string, timeZone: string): string {
  const day = date.replaceAll('-', '')
  const query = new URLSearchParams({
    src: calendarId,
    mode: 'DAY',
    dates: `${day}/${day}`,
    ctz: timeZone,
  })
  return `https://calendar.google.com/calendar/embed?${query}`
}

export function createRoomBookings({
  calendar,
  rooms,
  timeZone,
  now = () => new Date(),
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}: RoomBookingsDeps): RoomBookings {
  const cache = new Map<string, { until: number; busy: Promise<Map<string, RoomSlot[] | null>> }>()

  const busyOn = (google: RoomCalendar, email: string, ids: string[], date: string) => {
    const key = `${date} ${ids.join(' ')}`
    const at = now().getTime()
    const kept = cache.get(key)
    if (kept && kept.until > at) return kept.busy
    if (cache.size >= AGENDA_CACHE_LIMIT) cache.clear()
    const busy = google.busy(
      email,
      ids,
      zonedTime(date, '00:00', timeZone).toISOString(),
      zonedTime(dayAfter(date), '00:00', timeZone).toISOString(),
    )
    cache.set(key, { until: at + AGENDA_TTL_MS, busy })
    const drop = () => {
      if (cache.get(key)?.busy === busy) cache.delete(key)
    }
    busy.then((found) => {
      if ([...found.values()].includes(null)) drop()
    }, drop)
    return busy
  }

  const isFree = async (
    google: RoomCalendar,
    email: string,
    room: BookableRoom,
    slot: RoomSlot,
    own?: RoomSlot,
  ) => {
    const found = (await google.busy(email, [room.calendarId], slot.startsAt, slot.endsAt)).get(
      room.calendarId,
    )
    if (!found) throw new Error('google calendar could not read the agenda of a room')
    return !(own ? withoutSlot(found, own) : found).some((busy) => overlaps(busy, slot))
  }

  const answered = async (google: RoomCalendar, email: string, eventId: string, room: BookableRoom) => {
    let event = await google.find(email, eventId)
    for (let attempt = 1; attempt < ANSWER_TRIES; attempt += 1) {
      if (event?.answers[room.calendarId] !== 'pending') break
      await sleep(ANSWER_WAIT_MS)
      event = await google.find(email, eventId)
    }
    return event
  }

  const bookingOf = (event: RoomEvent, room: BookableRoom): RoomBooking | null => {
    const answer = event.answers[room.calendarId]
    if (!answer) return null
    return {
      id: event.id,
      roomId: room.id,
      roomName: room.name,
      title: event.title,
      startsAt: event.startsAt,
      endsAt: event.endsAt,
      answer,
      url: event.url,
    }
  }

  const bookedRoom = async (event: RoomEvent) =>
    (await rooms()).filter(isBookable).find((room) => room.id === event.roomId)

  return {
    async agendas(email, wanted) {
      const today = localDate(now(), timeZone)
      const date = wanted ?? today
      const last = localDate(new Date(now().getTime() + bookingDaysAhead * DAY_MS), timeZone)
      if (date < today || date > last) return null
      if (!calendar) return { date, timeZone, rooms: [] }
      const bookable = (await rooms()).filter(isBookable)
      const ids = bookable.map((room) => room.calendarId)
      const busy = await busyOn(calendar, email, ids, date).catch((error: unknown) => {
        console.error('room agendas could not be read', error)
        return new Map<string, RoomSlot[] | null>()
      })
      return {
        date,
        timeZone,
        rooms: bookable.map(
          (room): RoomAgenda => ({
            roomId: room.id,
            busy: busy.get(room.calendarId) ?? null,
            calendarUrl: roomDayUrl(room.calendarId, date, timeZone),
          }),
        ),
      }
    },

    async mine(email) {
      if (!calendar) return []
      const bookable = new Map((await rooms()).filter(isBookable).map((room) => [room.id, room]))
      const events = await calendar.upcoming(email, now().toISOString())
      return events.flatMap((event) => {
        const room = bookable.get(event.roomId)
        return (room && bookingOf(event, room)) ?? []
      })
    },

    async book(email, roomId, request) {
      const room = (await rooms()).find((candidate) => candidate.id === roomId)
      if (!room) return refused('unknown_room')
      if (!calendar || !isBookable(room)) return refused('room_without_calendar')
      if (!isBookableTime(request, now())) return refused('invalid_time')
      if (!(await isFree(calendar, email, room, request))) return refused('room_busy')
      const created = await calendar.create(email, {
        ...request,
        roomId: room.id,
        roomName: room.name,
        calendarId: room.calendarId,
      })
      cache.clear()
      const event = (await answered(calendar, email, created.id, room)) ?? created
      const booking = bookingOf(event, room)
      if (!booking || booking.answer === 'declined') {
        await calendar.remove(email, created.id, false)
        return refused('room_busy')
      }
      return { status: 'booked', booking }
    },

    async change(email, bookingId, request) {
      const before = calendar && (await calendar.find(email, bookingId))
      if (!calendar || !before || Date.parse(before.endsAt) <= now().getTime())
        return refused('unknown_booking')
      const room = await bookedRoom(before)
      if (!room || !before.answers[room.calendarId]) return refused('unknown_booking')
      const own = { startsAt: before.startsAt, endsAt: before.endsAt }
      const next = { startsAt: request.startsAt ?? own.startsAt, endsAt: request.endsAt ?? own.endsAt }
      const moved = next.startsAt !== own.startsAt || next.endsAt !== own.endsAt
      if (moved) {
        if (!isBookableTime(next, now(), own)) return refused('invalid_time')
        if (!(await isFree(calendar, email, room, next, own))) return refused('room_busy')
      }
      const title = request.title ?? before.title
      await calendar.change(
        email,
        bookingId,
        { ...(request.title === undefined ? {} : { title }), ...(moved ? next : {}) },
        before.hasGuests,
      )
      cache.clear()
      const after = moved ? await answered(calendar, email, bookingId, room) : { ...before, title }
      const booking = after && bookingOf(after, room)
      if (!booking) return refused('unknown_booking')
      if (moved && booking.answer === 'declined') {
        await calendar.change(email, bookingId, { title: before.title, ...own }, before.hasGuests)
        return refused('room_busy')
      }
      return { status: 'booked', booking }
    },

    async release(email, bookingId) {
      const event = calendar && (await calendar.find(email, bookingId))
      if (!calendar || !event) return refused('unknown_booking')
      const at = Math.floor(now().getTime() / MINUTE_MS) * MINUTE_MS
      if (Date.parse(event.endsAt) <= at) return refused('unknown_booking')
      if (Date.parse(event.startsAt) < at)
        await calendar.change(email, bookingId, { endsAt: new Date(at).toISOString() }, event.hasGuests)
      else await calendar.remove(email, bookingId, event.hasGuests)
      cache.clear()
      return { status: 'released' }
    },
  }
}
