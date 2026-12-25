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
  type RoomHolder,
  type RoomSlot,
  withoutSlot,
} from './room-booking.js'
import type { RoomCalendar, RoomEvent } from './room-calendar.js'
import type { RoomHold, RoomHoldStore } from './room-holds.js'

const AGENDA_TTL_MS = 20_000
const SETTLING_TTL_MS = 2_000
const SETTLING_MS = 15_000
const AGENDA_CACHE_LIMIT = 64
const ANSWER_TRIES = 5
const ANSWER_WAIT_MS = 600
const DAY_MS = 24 * 60 * 60_000
const MINUTE_MS = 60_000

type Refused = { status: 'refused'; reason: BookingRefusal }
export type BookingResult = { status: 'booked'; booking: RoomBooking } | Refused
export type ReleaseResult = { status: 'released' } | Refused

export type RoomBooker = { id: string; name: string; email: string }

export type RoomBookings = {
  agendas(email: string, date?: string): Promise<RoomAgendas | null>
  mine(email: string): Promise<RoomBooking[]>
  book(booker: RoomBooker, roomId: string, request: BookRoomRequest): Promise<BookingResult>
  change(booker: RoomBooker, bookingId: string, request: ChangeBookingRequest): Promise<BookingResult>
  release(booker: RoomBooker, bookingId: string): Promise<ReleaseResult>
}

export type RoomBookingsDeps = {
  calendar: RoomCalendar | null
  rooms: () => Promise<PlanRoom[]>
  holds: RoomHoldStore
  present: () => Promise<RoomBooker[]>
  timeZone: string
  now?: () => Date
  sleep?: (ms: number) => Promise<void>
}

type BookableRoom = PlanRoom & { calendarId: string }
type RoomHeld = [roomId: string, holder: RoomHolder]
type RoomsDay = { busy: Map<string, RoomSlot[] | null>; holders: Map<string, RoomHolder[]> }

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
  holds,
  present,
  timeZone,
  now = () => new Date(),
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}: RoomBookingsDeps): RoomBookings {
  const cache = new Map<string, { until: number; day: Promise<RoomsDay> }>()
  let settledAt = 0
  const forgetDays = () => {
    cache.clear()
    settledAt = now().getTime() + SETTLING_MS
  }

  const holderOf = async (
    google: RoomCalendar,
    hold: RoomHold,
    booker: RoomBooker | undefined,
    room: BookableRoom | undefined,
  ): Promise<RoomHeld | null> => {
    if (!booker || !room) return null
    const event = await google.find(booker.email, hold.eventId).catch(() => null)
    if (event?.answers[room.calendarId] !== 'accepted') return null
    const { startsAt, endsAt } = event
    return [room.id, { startsAt, endsAt, person: { id: booker.id, name: booker.name } }]
  }

  const bookedHere = async (
    google: RoomCalendar,
    bookable: BookableRoom[],
    people: RoomBooker[],
    from: string,
    to: string,
  ): Promise<RoomHeld[]> => {
    const bookers = new Map(people.map((person) => [person.id, person]))
    const byId = new Map(bookable.map((room) => [room.id, room]))
    const kept = await holds.between(from, to)
    const found = await Promise.all(
      kept.map((hold) => holderOf(google, hold, bookers.get(hold.personId), byId.get(hold.roomId))),
    )
    return found.filter((entry) => entry !== null)
  }

  const bookedInGoogle = async (
    google: RoomCalendar,
    viewerEmail: string,
    bookable: BookableRoom[],
    people: RoomBooker[],
    from: string,
    to: string,
  ): Promise<RoomHeld[]> => {
    const byEmail = new Map(people.map((person) => [person.email.toLowerCase(), person]))
    const found = await google.organizers(
      viewerEmail,
      bookable.map((room) => room.calendarId),
      from,
      to,
    )
    return bookable.flatMap((room) =>
      (found.get(room.calendarId) ?? []).flatMap(({ email, startsAt, endsAt }): RoomHeld[] => {
        const person = byEmail.get(email.toLowerCase())
        return person ? [[room.id, { startsAt, endsAt, person: { id: person.id, name: person.name } }]] : []
      }),
    )
  }

  const holdersBetween = async (
    google: RoomCalendar,
    viewerEmail: string,
    bookable: BookableRoom[],
    from: string,
    to: string,
  ) => {
    const people = await present()
    const found = await Promise.all(
      [
        bookedHere(google, bookable, people, from, to),
        bookedInGoogle(google, viewerEmail, bookable, people, from, to),
      ].map((read) =>
        read.catch((error: unknown): RoomHeld[] => {
          console.error('who booked the rooms could not be read', error)
          return []
        }),
      ),
    )
    const holders = new Map<string, RoomHolder[]>()
    for (const [roomId, holder] of found.flat()) {
      const kept = holders.get(roomId) ?? []
      const known = kept.some((other) => other.person.id === holder.person.id && overlaps(other, holder))
      if (!known) holders.set(roomId, [...kept, holder])
    }
    for (const kept of holders.values()) kept.sort((a, b) => a.startsAt.localeCompare(b.startsAt))
    return holders
  }

  const readDay = async (
    google: RoomCalendar,
    email: string,
    bookable: BookableRoom[],
    date: string,
  ): Promise<RoomsDay> => {
    const from = zonedTime(date, '00:00', timeZone).toISOString()
    const to = zonedTime(dayAfter(date), '00:00', timeZone).toISOString()
    const ids = bookable.map((room) => room.calendarId)
    const [busy, holders] = await Promise.all([
      google.busy(email, ids, from, to),
      holdersBetween(google, email, bookable, from, to).catch((error: unknown) => {
        console.error('who booked the rooms could not be read', error)
        return new Map<string, RoomHolder[]>()
      }),
    ])
    return { busy, holders }
  }

  const dayOf = (google: RoomCalendar, email: string, bookable: BookableRoom[], date: string) => {
    const key = `${date} ${bookable.map((room) => room.calendarId).join(' ')}`
    const at = now().getTime()
    const kept = cache.get(key)
    if (kept && kept.until > at) return kept.day
    if (cache.size >= AGENDA_CACHE_LIMIT) cache.clear()
    const day = readDay(google, email, bookable, date)
    cache.set(key, { until: at + (at < settledAt ? SETTLING_TTL_MS : AGENDA_TTL_MS), day })
    const drop = () => {
      if (cache.get(key)?.day === day) cache.delete(key)
    }
    day.then(({ busy }) => {
      if ([...busy.values()].includes(null)) drop()
    }, drop)
    return day
  }

  const remember = async (act: () => Promise<void>) => {
    try {
      await act()
    } catch (error) {
      console.error('who booked a room could not be kept', error)
    }
    forgetDays()
  }
  const keepHold = (booker: RoomBooker, booking: RoomBooking) =>
    remember(async () => {
      await holds.keep({
        eventId: booking.id,
        roomId: booking.roomId,
        personId: booker.id,
        startsAt: booking.startsAt,
        endsAt: booking.endsAt,
      })
      await holds.dropEndedBefore(new Date(now().getTime() - DAY_MS).toISOString())
    })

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
      const { busy, holders } = await dayOf(calendar, email, bookable, date).catch(
        (error: unknown): RoomsDay => {
          console.error('room agendas could not be read', error)
          return { busy: new Map(), holders: new Map() }
        },
      )
      return {
        date,
        timeZone,
        rooms: bookable.map(
          (room): RoomAgenda => ({
            roomId: room.id,
            busy: busy.get(room.calendarId) ?? null,
            holders: holders.get(room.id) ?? [],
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

    async book(booker, roomId, request) {
      const { email } = booker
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
      forgetDays()
      const event = (await answered(calendar, email, created.id, room)) ?? created
      const booking = bookingOf(event, room)
      if (!booking || booking.answer === 'declined') {
        await calendar.remove(email, created.id, false)
        return refused('room_busy')
      }
      await keepHold(booker, booking)
      return { status: 'booked', booking }
    },

    async change(booker, bookingId, request) {
      const { email } = booker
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
      forgetDays()
      const after = moved ? await answered(calendar, email, bookingId, room) : { ...before, title }
      const booking = after && bookingOf(after, room)
      if (!booking) return refused('unknown_booking')
      if (moved && booking.answer === 'declined') {
        await calendar.change(email, bookingId, { title: before.title, ...own }, before.hasGuests)
        return refused('room_busy')
      }
      await keepHold(booker, booking)
      return { status: 'booked', booking }
    },

    async release({ email }, bookingId) {
      const event = calendar && (await calendar.find(email, bookingId))
      if (!calendar || !event) return refused('unknown_booking')
      const at = Math.floor(now().getTime() / MINUTE_MS) * MINUTE_MS
      if (Date.parse(event.endsAt) <= at) return refused('unknown_booking')
      if (Date.parse(event.startsAt) < at)
        await calendar.change(email, bookingId, { endsAt: new Date(at).toISOString() }, event.hasGuests)
      else await calendar.remove(email, bookingId, event.hasGuests)
      await remember(() => holds.drop(bookingId))
      return { status: 'released' }
    },
  }
}
