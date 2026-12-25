import { createSign, randomUUID } from 'node:crypto'
import {
  calendarFederationOf,
  delegatedGoogleTokens,
  type GoogleFederationConfig,
} from '../../accounts/google-federation.js'
import type { BusyInterval, Calendar, CalendarEventInput, EventTime } from '../ports.js'

export type ServiceAccountKey = { client_email: string; private_key: string }

export type GoogleCalendarConfig = { key: ServiceAccountKey } | { federation: GoogleFederationConfig }

export function loadGoogleCalendarConfig(
  env: NodeJS.ProcessEnv = process.env,
): GoogleCalendarConfig | undefined {
  const federation = calendarFederationOf(env)
  if (federation) return { federation }
  const { GOOGLE_SERVICE_ACCOUNT_KEY } = env
  if (!GOOGLE_SERVICE_ACCOUNT_KEY) return undefined
  const key = JSON.parse(GOOGLE_SERVICE_ACCOUNT_KEY) as ServiceAccountKey
  if (!key.client_email || !key.private_key)
    throw new Error('GOOGLE_SERVICE_ACCOUNT_KEY is not a service account key')
  return { key }
}

const CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar'
export const OWN_EVENTS_SCOPE = 'https://www.googleapis.com/auth/calendar.events.owned'
export const FREE_BUSY_SCOPE = 'https://www.googleapis.com/auth/calendar.freebusy'
export const READ_EVENTS_SCOPE = 'https://www.googleapis.com/auth/calendar.events.readonly'
const TOKEN_URL = 'https://oauth2.googleapis.com/token'
const API = 'https://www.googleapis.com/calendar/v3'

type MeetEvent = {
  id: string
  status?: string
  start?: { dateTime?: string }
  end?: { dateTime?: string }
  hangoutLink?: string
  conferenceData?: { entryPoints?: { entryPointType?: string; uri?: string }[] }
}

export function meetLinkOf(event: MeetEvent): string | null {
  const video = event.conferenceData?.entryPoints?.find((entry) => entry.entryPointType === 'video')?.uri
  const link = event.hangoutLink ?? video ?? null
  return link?.startsWith('https://meet.google.com/') ? link : null
}

const base64url = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')

export function serviceAccountTokens(
  key: ServiceAccountKey,
  fetcher: typeof fetch,
  now: () => number = Date.now,
) {
  const cache = new Map<string, { token: string; expiresAt: number }>()
  return async (subject: string, scope: string): Promise<string> => {
    const cacheKey = `${subject} ${scope}`
    const cached = cache.get(cacheKey)
    if (cached && cached.expiresAt > now() + 60_000) return cached.token
    const issuedAt = Math.floor(now() / 1000)
    const unsigned = `${base64url({ alg: 'RS256', typ: 'JWT' })}.${base64url({
      iss: key.client_email,
      sub: subject,
      scope,
      aud: TOKEN_URL,
      iat: issuedAt,
      exp: issuedAt + 3600,
    })}`
    const signature = createSign('RSA-SHA256').update(unsigned).sign(key.private_key, 'base64url')
    const response = await fetcher(TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: `${unsigned}.${signature}`,
      }),
    })
    const body = (await response.json().catch(() => ({}))) as { access_token?: string; expires_in?: number }
    if (!response.ok || !body.access_token)
      throw new Error(`google token failed with status ${response.status}`)
    cache.set(cacheKey, { token: body.access_token, expiresAt: now() + (body.expires_in ?? 3600) * 1000 })
    return body.access_token
  }
}

export type CalendarUse = 'events' | 'freeBusy' | 'readEvents'

const scopes: Record<CalendarUse, string> = {
  events: OWN_EVENTS_SCOPE,
  freeBusy: FREE_BUSY_SCOPE,
  readEvents: READ_EVENTS_SCOPE,
}

export function calendarTokens(
  config: GoogleCalendarConfig,
  fetcher: typeof fetch = fetch,
): (subject: string, use: CalendarUse) => Promise<string> {
  if ('key' in config) {
    const tokens = serviceAccountTokens(config.key, fetcher)
    return (subject) => tokens(subject, CALENDAR_SCOPE)
  }
  const tokens = delegatedGoogleTokens(config.federation, fetcher)
  return (subject, use) => tokens(subject, scopes[use])
}

export function createGoogleCalendar(
  config: GoogleCalendarConfig,
  emailOf: (personId: string) => Promise<string | undefined>,
  fetcher: typeof fetch = fetch,
): Calendar {
  const token = calendarTokens(config, fetcher)
  const call = async <T>(subject: string, path: string, body?: unknown): Promise<T> => {
    const response = await fetcher(`${API}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        authorization: `Bearer ${await token(subject, path === '/freeBusy' ? 'freeBusy' : 'events')}`,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    if (!response.ok)
      throw new Error(`google calendar ${path.split('?')[0]} failed with status ${response.status}`)
    return (await response.json()) as T
  }
  const emails = async (personIds: string[]) => {
    const found = await Promise.all(personIds.map((id) => emailOf(id)))
    return found.filter((email): email is string => Boolean(email))
  }
  return {
    async busy(personIds: string[], from: string, to: string): Promise<BusyInterval[]> {
      const items = await emails(personIds)
      const [subject] = items
      if (!subject) return []
      const result = await call<{
        calendars?: Record<string, { busy?: BusyInterval[]; errors?: unknown[] }>
      }>(subject, '/freeBusy', { timeMin: from, timeMax: to, items: items.map((id) => ({ id })) })
      return Object.values(result.calendars ?? {}).flatMap((calendar) => {
        if (calendar.errors?.length) throw new Error('google calendar could not read an interviewer agenda')
        return calendar.busy ?? []
      })
    },
    async createEvent(event: CalendarEventInput) {
      const team = await emails(event.attendeePersonIds)
      const organizer = (await emailOf(event.organizerPersonId)) ?? team[0]
      if (!organizer) throw new Error('google calendar needs an organizer with a work e-mail')
      const attendees = [...team, ...event.guestEmails]
      const created = await call<MeetEvent>(
        organizer,
        '/calendars/primary/events?conferenceDataVersion=1&sendUpdates=all',
        {
          summary: event.title,
          description: event.description,
          start: { dateTime: event.startsAt },
          end: { dateTime: event.endsAt },
          attendees: [...new Set(attendees)].map((email) => ({ email })),
          conferenceData: {
            createRequest: {
              requestId: randomUUID(),
              conferenceSolutionKey: { type: 'hangoutsMeet' },
            },
          },
        },
      )
      return { eventId: created.id, meetingUrl: meetLinkOf(created) }
    },
    async meetingUrl(organizerPersonId, eventId) {
      const organizer = await emailOf(organizerPersonId)
      if (!organizer) return null
      return meetLinkOf(
        await call<MeetEvent>(organizer, `/calendars/primary/events/${encodeURIComponent(eventId)}`),
      )
    },
    async eventTime(organizerPersonId, eventId): Promise<EventTime | null> {
      const organizer = await emailOf(organizerPersonId)
      if (!organizer) return null
      const event = await call<MeetEvent>(
        organizer,
        `/calendars/primary/events/${encodeURIComponent(eventId)}`,
      )
      if (!event.start?.dateTime || !event.end?.dateTime) return null
      return {
        startsAt: new Date(event.start.dateTime).toISOString(),
        endsAt: new Date(event.end.dateTime).toISOString(),
        cancelled: event.status === 'cancelled',
      }
    },
  }
}
