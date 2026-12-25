import type { BookingAnswer, RoomSlot } from './room-booking.js'

export type RoomEvent = {
  id: string
  roomId: string
  title: string
  startsAt: string
  endsAt: string
  answers: Record<string, BookingAnswer>
  hasGuests: boolean
  url: string | null
}

export type NewRoomEvent = {
  roomId: string
  roomName: string
  calendarId: string
  title: string
  startsAt: string
  endsAt: string
}

export type RoomOrganizer = RoomSlot & { email: string }

export type RoomEventChange = { title?: string; startsAt?: string; endsAt?: string }

export type RoomCalendar = {
  busy(
    email: string,
    calendarIds: readonly string[],
    from: string,
    to: string,
  ): Promise<Map<string, RoomSlot[] | null>>
  organizers(
    email: string,
    calendarIds: readonly string[],
    from: string,
    to: string,
  ): Promise<Map<string, RoomOrganizer[]>>
  create(email: string, event: NewRoomEvent): Promise<RoomEvent>
  find(email: string, eventId: string): Promise<RoomEvent | null>
  change(email: string, eventId: string, change: RoomEventChange, notify: boolean): Promise<void>
  remove(email: string, eventId: string, notify: boolean): Promise<void>
  upcoming(email: string, from: string): Promise<RoomEvent[]>
}

export function inMemoryRoomCalendar(
  initial: Record<string, (RoomSlot & { email?: string })[]> = {},
): RoomCalendar & { events: () => (RoomEvent & { email: string })[] } {
  const events = new Map<string, RoomEvent & { email: string }>()
  const heldBetween = (calendarId: string, from: string, to: string) =>
    [
      ...(initial[calendarId] ?? []),
      ...[...events.values()].filter(({ answers }) => answers[calendarId] === 'accepted'),
    ]
      .filter((slot) => slot.startsAt < to && slot.endsAt > from)
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
  const owned = (email: string, eventId: string) => {
    const event = events.get(eventId)
    return event?.email === email ? event : undefined
  }
  let count = 0
  return {
    events: () => [...events.values()],
    async busy(_email, calendarIds, from, to) {
      return new Map(
        calendarIds.map((id) => [
          id,
          heldBetween(id, from, to).map(({ startsAt, endsAt }) => ({ startsAt, endsAt })),
        ]),
      )
    },
    async organizers(_email, calendarIds, from, to) {
      return new Map(
        calendarIds.map((id) => [
          id,
          heldBetween(id, from, to).flatMap(({ email, startsAt, endsAt }) =>
            email ? [{ email, startsAt, endsAt }] : [],
          ),
        ]),
      )
    },
    async create(email, { roomId, calendarId, title, startsAt, endsAt }) {
      count += 1
      const event = {
        id: `example-${count}`,
        email,
        roomId,
        title,
        startsAt,
        endsAt,
        answers: { [calendarId]: 'accepted' as const },
        hasGuests: false,
        url: null,
      }
      events.set(event.id, event)
      return event
    },
    async find(email, eventId) {
      return owned(email, eventId) ?? null
    },
    async change(email, eventId, change) {
      const event = owned(email, eventId)
      if (event) events.set(eventId, { ...event, ...change })
    },
    async remove(email, eventId) {
      if (owned(email, eventId)) events.delete(eventId)
    },
    async upcoming(email, from) {
      return [...events.values()]
        .filter((event) => event.email === email && event.endsAt > from)
        .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
    },
  }
}
