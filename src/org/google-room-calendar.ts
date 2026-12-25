import { type AwsCredentials, federatedGoogleToken } from '../accounts/google-federation.js'
import { calendarTokens, type GoogleCalendarConfig } from '../recruiting/channels/google.js'
import type { BookingAnswer, RoomSlot } from './room-booking.js'
import type { RoomCalendar, RoomEvent, RoomOrganizer } from './room-calendar.js'

const API = 'https://www.googleapis.com/calendar/v3'
const EVENTS = '/calendars/primary/events'
const MARKER = 'colmeiaRoomBooking'
const ROOM = 'colmeiaRoomId'
const UPCOMING_LIMIT = 50
const ROOM_READ_SCOPE = 'https://www.googleapis.com/auth/calendar.events.readonly'
const ROOM_FIELDS =
  'items(status,start,end,organizer(email),creator(email),attendees(email,self,responseStatus))'
const ROOM_DAY_LIMIT = 250

type GoogleAttendee = {
  email?: string
  resource?: boolean
  self?: boolean
  organizer?: boolean
  responseStatus?: string
}

type GoogleEvent = {
  id: string
  status?: string
  summary?: string
  htmlLink?: string
  start?: { dateTime?: string }
  end?: { dateTime?: string }
  organizer?: { email?: string }
  creator?: { email?: string }
  attendees?: GoogleAttendee[]
  extendedProperties?: { private?: Record<string, string> }
}

type GoogleFreeBusy = {
  calendars?: Record<string, { busy?: { start: string; end: string }[]; errors?: unknown[] }>
}

const answerOf = (status: string | undefined): BookingAnswer =>
  status === 'accepted' || status === 'declined' ? status : 'pending'

const instantOf = (value: string) => new Date(value).toISOString()

export function roomEventOf(event: GoogleEvent): RoomEvent | null {
  const marks = event.extendedProperties?.private
  const roomId = marks?.[ROOM]
  if (event.status === 'cancelled' || marks?.[MARKER] !== 'yes' || !roomId) return null
  if (!event.start?.dateTime || !event.end?.dateTime) return null
  const attendees = event.attendees ?? []
  return {
    id: event.id,
    roomId,
    title: event.summary ?? '',
    startsAt: instantOf(event.start.dateTime),
    endsAt: instantOf(event.end.dateTime),
    answers: Object.fromEntries(
      attendees.flatMap(({ email, resource, responseStatus }) =>
        resource && email ? [[email.toLowerCase(), answerOf(responseStatus)]] : [],
      ),
    ),
    hasGuests: attendees.some((attendee) => !attendee.resource && !attendee.self && !attendee.organizer),
    url: event.htmlLink?.startsWith('https://') ? event.htmlLink : null,
  }
}

export function roomOrganizerOf(event: Omit<GoogleEvent, 'id'>): RoomOrganizer | null {
  const { status, start, end, attendees = [] } = event
  if (status === 'cancelled' || !start?.dateTime || !end?.dateTime) return null
  if (attendees.some((attendee) => attendee.self && attendee.responseStatus === 'declined')) return null
  const email = [event.organizer?.email, event.creator?.email].find(
    (address) => address && !address.endsWith('calendar.google.com'),
  )
  if (!email) return null
  return {
    email: email.toLowerCase(),
    startsAt: instantOf(start.dateTime),
    endsAt: instantOf(end.dateTime),
  }
}

export function createGoogleRoomCalendar(
  config: GoogleCalendarConfig,
  fetcher: typeof fetch = fetch,
  credentials?: () => Promise<AwsCredentials>,
): RoomCalendar {
  const token = calendarTokens(config, fetcher)
  const ownToken =
    'federation' in config
      ? federatedGoogleToken(config.federation, ROOM_READ_SCOPE, fetcher, credentials)
      : null
  const call = async (email: string, method: string, path: string, body?: unknown): Promise<Response> => {
    const response = await fetcher(`${API}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${await token(email, path === '/freeBusy' ? 'freeBusy' : 'events')}`,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    if (response.ok || response.status === 404 || response.status === 410) return response
    throw new Error(`google calendar ${method} of a room booking failed with status ${response.status}`)
  }
  const json = async <T>(response: Response): Promise<T> => {
    if (!response.ok) throw new Error(`google calendar answered a room booking with ${response.status}`)
    return (await response.json()) as T
  }
  const eventPath = (eventId: string) => `${EVENTS}/${encodeURIComponent(eventId)}`
  const updates = (notify: boolean) => `sendUpdates=${notify ? 'all' : 'none'}`

  return {
    async busy(email, calendarIds, from, to) {
      const result = new Map<string, RoomSlot[] | null>(calendarIds.map((id) => [id, null]))
      if (calendarIds.length === 0) return result
      const { calendars = {} } = await json<GoogleFreeBusy>(
        await call(email, 'POST', '/freeBusy', {
          timeMin: from,
          timeMax: to,
          items: calendarIds.map((id) => ({ id })),
        }),
      )
      for (const id of calendarIds) {
        const calendar = calendars[id]
        if (!calendar || calendar.errors?.length) continue
        result.set(
          id,
          (calendar.busy ?? []).map((slot) => ({
            startsAt: instantOf(slot.start),
            endsAt: instantOf(slot.end),
          })),
        )
      }
      return result
    },
    async organizers(calendarIds, from, to) {
      if (!ownToken || calendarIds.length === 0) return new Map()
      const headers = { authorization: `Bearer ${await ownToken()}` }
      const query = new URLSearchParams({
        timeMin: from,
        timeMax: to,
        singleEvents: 'true',
        orderBy: 'startTime',
        maxResults: String(ROOM_DAY_LIMIT),
        fields: ROOM_FIELDS,
      })
      const read = async (id: string): Promise<[string, RoomOrganizer[]]> => {
        const response = await fetcher(`${API}/calendars/${encodeURIComponent(id)}/events?${query}`, {
          headers,
        })
        if (response.status === 403 || response.status === 404) return [id, []]
        const { items = [] } = await json<{ items?: GoogleEvent[] }>(response)
        return [id, items.flatMap((item) => roomOrganizerOf(item) ?? [])]
      }
      return new Map(await Promise.all(calendarIds.map(read)))
    },
    async create(email, { roomId, roomName, calendarId, title, startsAt, endsAt }) {
      const created = roomEventOf(
        await json<GoogleEvent>(
          await call(email, 'POST', `${EVENTS}?${updates(false)}`, {
            summary: title,
            location: roomName,
            start: { dateTime: startsAt },
            end: { dateTime: endsAt },
            attendees: [
              { email, responseStatus: 'accepted' },
              { email: calendarId, resource: true },
            ],
            extendedProperties: { private: { [MARKER]: 'yes', [ROOM]: roomId } },
          }),
        ),
      )
      if (!created) throw new Error('google calendar created a room booking without its mark')
      return created
    },
    async find(email, eventId) {
      const response = await call(email, 'GET', eventPath(eventId))
      return response.ok ? roomEventOf((await response.json()) as GoogleEvent) : null
    },
    async change(email, eventId, { title, startsAt, endsAt }, notify) {
      await json(
        await call(email, 'PATCH', `${eventPath(eventId)}?${updates(notify)}`, {
          ...(title === undefined ? {} : { summary: title }),
          ...(startsAt === undefined ? {} : { start: { dateTime: startsAt } }),
          ...(endsAt === undefined ? {} : { end: { dateTime: endsAt } }),
        }),
      )
    },
    async remove(email, eventId, notify) {
      await call(email, 'DELETE', `${eventPath(eventId)}?${updates(notify)}`)
    },
    async upcoming(email, from) {
      const query = new URLSearchParams({
        privateExtendedProperty: `${MARKER}=yes`,
        timeMin: from,
        singleEvents: 'true',
        orderBy: 'startTime',
        maxResults: String(UPCOMING_LIMIT),
      })
      const { items = [] } = await json<{ items?: GoogleEvent[] }>(
        await call(email, 'GET', `${EVENTS}?${query}`),
      )
      return items.flatMap((item) => roomEventOf(item) ?? [])
    },
  }
}
