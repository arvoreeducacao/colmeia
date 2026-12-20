import type { Pool } from '../db/pool.js'
import { type ServiceAccountKey, serviceAccountTokens } from '../recruiting/channels/google.js'

export const CALENDAR_LOOKBACK_DAYS = 90
export const CALENDAR_RECHECK_HOURS = 20
export const ONE_ON_ONE_MAX_ATTENDEES = 3
export const CALENDAR_AHEAD_DAYS = 28

const CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar'
const API = 'https://www.googleapis.com/calendar/v3'

export type CalendarEvent = {
  status?: string
  recurringEventId?: string
  originalStartTime?: { dateTime?: string }
  start?: { dateTime?: string }
  end?: { dateTime?: string }
  attendees?: { email?: string; responseStatus?: string; resource?: boolean }[]
}

export type OneOnOneStatus = 'scheduled' | 'held' | 'cancelled'

export type CalendarOneOnOne = { email: string; startsAt: string; status: OneOnOneStatus }

export type ListedOneOnOne = CalendarOneOnOne & { onCalendar: boolean }

export type RecordedOneOnOne = { email: string; heldAt: string; minutes: number | null }

const MINUTE = 60 * 1000
export const CALENDAR_MATCH_MS = 60 * MINUTE
export const SPLIT_GAP_MS = 15 * MINUTE
const UNKNOWN_LENGTH_MINUTES = 30

function joinSplits(recordings: readonly RecordedOneOnOne[]): { email: string; heldAt: string }[] {
  const joined: { email: string; heldAt: string; endsAt: number }[] = []
  for (const recording of [...recordings].sort((a, b) => a.heldAt.localeCompare(b.heldAt))) {
    const email = recording.email.toLowerCase()
    const startsAt = Date.parse(recording.heldAt)
    const endsAt = startsAt + (recording.minutes ?? UNKNOWN_LENGTH_MINUTES) * MINUTE
    const previous = joined.findLast((item) => item.email === email)
    if (previous && startsAt - previous.endsAt <= SPLIT_GAP_MS)
      previous.endsAt = Math.max(previous.endsAt, endsAt)
    else joined.push({ email, heldAt: recording.heldAt, endsAt })
  }
  return joined
}

export function withRecordings(
  items: readonly CalendarOneOnOne[],
  recordings: readonly RecordedOneOnOne[],
): ListedOneOnOne[] {
  const onCalendar: ListedOneOnOne[] = items.map((item) => ({ ...item, onCalendar: true }))
  const offCalendar: ListedOneOnOne[] = []
  for (const { email, heldAt } of joinSplits(recordings)) {
    const distance = (item: ListedOneOnOne) => Math.abs(Date.parse(item.startsAt) - Date.parse(heldAt))
    const near = onCalendar
      .filter((item) => item.email === email && distance(item) <= CALENDAR_MATCH_MS)
      .sort((a, b) => distance(a) - distance(b))
    if (near.some((item) => item.status !== 'cancelled')) continue
    if (near[0]) near[0].status = 'held'
    else offCalendar.push({ email, startsAt: heldAt, status: 'held', onCalendar: false })
  }
  return [...onCalendar, ...offCalendar].sort((a, b) => a.startsAt.localeCompare(b.startsAt))
}

export type MeetingCalendar = {
  lastMeetings(
    leaderEmail: string,
    reportEmails: readonly string[],
    from: string,
    to: string,
  ): Promise<Map<string, string>>
  oneOnOnes?(
    leaderEmail: string,
    reportEmails: readonly string[],
    from: string,
    to: string,
    now: string,
  ): Promise<CalendarOneOnOne[]>
}

export function oneOnOnesOf(
  events: readonly CalendarEvent[],
  leaderEmail: string,
  reportEmails: readonly string[],
  now: string,
): CalendarOneOnOne[] {
  const leader = leaderEmail.toLowerCase()
  const reports = new Set(reportEmails.map((email) => email.toLowerCase()))
  const series = new Map<string, NonNullable<CalendarEvent['attendees']>>()
  for (const event of events)
    if (event.recurringEventId && event.attendees?.length) series.set(event.recurringEventId, event.attendees)
  const found = new Map<string, CalendarOneOnOne>()
  for (const event of events) {
    const start = event.start?.dateTime ?? event.originalStartTime?.dateTime
    if (!start) continue
    const attendees = event.attendees?.length
      ? event.attendees
      : event.recurringEventId
        ? (series.get(event.recurringEventId) ?? [])
        : []
    const people = attendees.filter((attendee) => !attendee.resource && attendee.email)
    if (people.length < 2 || people.length > ONE_ON_ONE_MAX_ATTENDEES) continue
    const declined = new Set(
      people
        .filter((attendee) => attendee.responseStatus === 'declined')
        .map((attendee) => (attendee.email as string).toLowerCase()),
    )
    const emails = people.map((attendee) => (attendee.email as string).toLowerCase())
    if (!emails.includes(leader)) continue
    const startsAt = new Date(start).toISOString()
    const endsAt = event.end?.dateTime ? new Date(event.end.dateTime).toISOString() : startsAt
    for (const email of emails) {
      if (!reports.has(email)) continue
      const status: OneOnOneStatus =
        event.status === 'cancelled' || declined.has(leader) || declined.has(email)
          ? 'cancelled'
          : endsAt <= now
            ? 'held'
            : 'scheduled'
      const key = `${email}:${startsAt}`
      const known = found.get(key)
      if (!known || (known.status === 'cancelled' && status !== 'cancelled'))
        found.set(key, { email, startsAt, status })
    }
  }
  return [...found.values()].sort((a, b) => a.startsAt.localeCompare(b.startsAt))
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
  const listEvents = async (leaderEmail: string, from: string, to: string, showDeleted: boolean) => {
    const events: CalendarEvent[] = []
    let pageToken: string | undefined
    do {
      const query = new URLSearchParams({
        timeMin: from,
        timeMax: to,
        singleEvents: 'true',
        showDeleted: String(showDeleted),
        maxResults: '2500',
        fields:
          'items(status,recurringEventId,originalStartTime,start,end,attendees(email,responseStatus,resource)),nextPageToken',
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
    return events
  }
  return {
    async lastMeetings(leaderEmail, reportEmails, from, to) {
      return lastMeetingsOf(await listEvents(leaderEmail, from, to, false), leaderEmail, reportEmails, to)
    },
    async oneOnOnes(leaderEmail, reportEmails, from, to, now) {
      return oneOnOnesOf(await listEvents(leaderEmail, from, to, true), leaderEmail, reportEmails, now)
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
