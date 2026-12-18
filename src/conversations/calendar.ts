import type { Pool } from '../db/pool.js'
import { type ServiceAccountKey, serviceAccountTokens } from '../recruiting/channels/google.js'

export const CALENDAR_LOOKBACK_DAYS = 90
export const CALENDAR_RECHECK_HOURS = 20
export const ONE_ON_ONE_MAX_ATTENDEES = 3

const CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar'
const API = 'https://www.googleapis.com/calendar/v3'

export type CalendarEvent = {
  status?: string
  start?: { dateTime?: string }
  end?: { dateTime?: string }
  attendees?: { email?: string; responseStatus?: string; resource?: boolean }[]
}

export type MeetingCalendar = {
  lastMeetings(
    leaderEmail: string,
    reportEmails: readonly string[],
    from: string,
    to: string,
  ): Promise<Map<string, string>>
}

export function lastMeetingsOf(
  events: readonly CalendarEvent[],
  leaderEmail: string,
  reportEmails: readonly string[],
  to: string,
): Map<string, string> {
  const leader = leaderEmail.toLowerCase()
  const reports = new Set(reportEmails.map((email) => email.toLowerCase()))
  const found = new Map<string, string>()
  for (const event of events) {
    const end = event.end?.dateTime
    if (event.status === 'cancelled' || !event.start?.dateTime || !end) continue
    const endsAt = new Date(end).toISOString()
    if (endsAt > to) continue
    const people = (event.attendees ?? []).filter((attendee) => !attendee.resource && attendee.email)
    if (people.length < 2 || people.length > ONE_ON_ONE_MAX_ATTENDEES) continue
    const declined = (email: string) =>
      people.some(
        (attendee) => attendee.email?.toLowerCase() === email && attendee.responseStatus === 'declined',
      )
    const emails = people.map((attendee) => (attendee.email as string).toLowerCase())
    if (!emails.includes(leader) || declined(leader)) continue
    for (const email of emails) {
      if (!reports.has(email) || declined(email)) continue
      const last = found.get(email)
      if (!last || last < endsAt) found.set(email, endsAt)
    }
  }
  return found
}

export function createMeetingCalendar(
  key: ServiceAccountKey,
  fetcher: typeof fetch = fetch,
): MeetingCalendar {
  const token = serviceAccountTokens(key, fetcher)
  return {
    async lastMeetings(leaderEmail, reportEmails, from, to) {
      const events: CalendarEvent[] = []
      let pageToken: string | undefined
      do {
        const query = new URLSearchParams({
          timeMin: from,
          timeMax: to,
          singleEvents: 'true',
          maxResults: '2500',
          fields: 'items(status,start,end,attendees(email,responseStatus,resource)),nextPageToken',
          ...(pageToken ? { pageToken } : {}),
        })
        const response = await fetcher(`${API}/calendars/primary/events?${query}`, {
          headers: { authorization: `Bearer ${await token(leaderEmail, CALENDAR_SCOPE)}` },
        })
        if (!response.ok) throw new Error(`google calendar events failed with status ${response.status}`)
        const body = (await response.json()) as { items?: CalendarEvent[]; nextPageToken?: string }
        events.push(...(body.items ?? []))
        pageToken = body.nextPageToken
      } while (pageToken)
      return lastMeetingsOf(events, leaderEmail, reportEmails, to)
    },
  }
}

export type CalendarMeeting = { leaderId: string; personId: string; metAt: string | null; checkedAt: string }

export type CalendarMeetings = {
  ofLeaders(leaderIds: readonly string[]): Promise<CalendarMeeting[]>
  save(rows: readonly CalendarMeeting[]): Promise<void>
}

export class CalendarMeetingStore implements CalendarMeetings {
  constructor(private readonly pool: Pool) {}

  async ofLeaders(leaderIds: readonly string[]): Promise<CalendarMeeting[]> {
    if (leaderIds.length === 0) return []
    const { rows } = await this.pool.query<{
      leader_id: string
      person_id: string
      met_at: Date | null
      checked_at: Date
    }>('SELECT leader_id, person_id, met_at, checked_at FROM one_on_one_calendar WHERE leader_id = ANY($1)', [
      leaderIds,
    ])
    return rows.map((row) => ({
      leaderId: row.leader_id,
      personId: row.person_id,
      metAt: row.met_at?.toISOString() ?? null,
      checkedAt: row.checked_at.toISOString(),
    }))
  }

  async save(rows: readonly CalendarMeeting[]): Promise<void> {
    for (const row of rows)
      await this.pool.query(
        `INSERT INTO one_on_one_calendar (leader_id, person_id, met_at, checked_at) VALUES ($1, $2, $3, $4)
         ON CONFLICT (leader_id, person_id) DO UPDATE SET met_at = GREATEST(one_on_one_calendar.met_at, $3), checked_at = $4`,
        [row.leaderId, row.personId, row.metAt, row.checkedAt],
      )
  }
}
