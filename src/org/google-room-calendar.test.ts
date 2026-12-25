import { generateKeyPairSync } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { createGoogleRoomCalendar, roomOrganizerOf } from './google-room-calendar.js'
import { withoutSlot } from './room-booking.js'

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const key = {
  client_email: 'calendar@example.iam.gserviceaccount.com',
  private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
}
const federation = {
  provider: 'projects/1/locations/global/workloadIdentityPools/pool/providers/aws',
  serviceAccount: 'calendar@example.iam.gserviceaccount.com',
}
const me = 'otavio@example.com'
const roomCalendar = 'example-room@resource.calendar.google.com'
const otherRoom = 'other-room@resource.calendar.google.com'

const event = (extra: Record<string, unknown> = {}) => ({
  id: 'abc',
  status: 'confirmed',
  summary: 'Planejamento',
  htmlLink: 'https://www.google.com/calendar/event?eid=abc',
  start: { dateTime: '2026-12-15T11:00:00-03:00' },
  end: { dateTime: '2026-12-15T12:00:00-03:00' },
  attendees: [
    { email: me, self: true, organizer: true, responseStatus: 'accepted' },
    { email: roomCalendar, resource: true, responseStatus: 'needsAction' },
  ],
  extendedProperties: { private: { colmeiaRoomBooking: 'yes', colmeiaRoomId: 'room-1' } },
  ...extra,
})

function google(answer: { status?: number; body?: unknown }) {
  const calls: { method: string; url: URL; body: unknown }[] = []
  const fetcher = (async (url: string, init: RequestInit) => {
    if (url.startsWith('https://oauth2.googleapis.com/'))
      return Response.json({ access_token: 'token', expires_in: 3600 })
    calls.push({
      method: String(init.method),
      url: new URL(url),
      body: init.body ? JSON.parse(String(init.body)) : undefined,
    })
    return new Response(answer.body === undefined ? null : JSON.stringify(answer.body), {
      status: answer.status ?? 200,
    })
  }) as unknown as typeof fetch
  return { calls, calendar: createGoogleRoomCalendar({ key }, fetcher) }
}

describe('google room calendar', () => {
  it('reads every room in one question and tells an unreadable room from a free one', async () => {
    const { calls, calendar } = google({
      body: {
        calendars: {
          [roomCalendar]: {
            busy: [{ start: '2026-12-15T11:00:00-03:00', end: '2026-12-15T12:00:00-03:00' }],
          },
          [otherRoom]: { errors: [{ reason: 'notFound' }], busy: [] },
        },
      },
    })
    const busy = await calendar.busy(
      me,
      [roomCalendar, otherRoom],
      '2026-12-15T03:00:00.000Z',
      '2026-12-16T03:00:00.000Z',
    )
    expect(calls).toHaveLength(1)
    expect(busy.get(roomCalendar)).toEqual([
      { startsAt: '2026-12-15T14:00:00.000Z', endsAt: '2026-12-15T15:00:00.000Z' },
    ])
    expect(busy.get(otherRoom)).toBeNull()
  })

  it('invites the room from the agenda of the person, without e-mails', async () => {
    const { calls, calendar } = google({ body: event() })
    const created = await calendar.create(me, {
      roomId: 'room-1',
      roomName: 'Favo',
      calendarId: roomCalendar,
      title: 'Planejamento',
      startsAt: '2026-12-15T14:00:00.000Z',
      endsAt: '2026-12-15T15:00:00.000Z',
    })
    expect(created).toMatchObject({
      id: 'abc',
      roomId: 'room-1',
      startsAt: '2026-12-15T14:00:00.000Z',
      answers: { [roomCalendar]: 'pending' },
      hasGuests: false,
    })
    expect(calls[0]?.url.pathname).toBe('/calendar/v3/calendars/primary/events')
    expect(calls[0]?.url.searchParams.get('sendUpdates')).toBe('none')
    expect(calls[0]?.body).toMatchObject({
      summary: 'Planejamento',
      location: 'Favo',
      attendees: [{ email: me }, { email: roomCalendar, resource: true }],
    })
  })

  it.each([
    ['a meeting made outside Colmeia', { extendedProperties: undefined }],
    ['a cancelled meeting', { status: 'cancelled' }],
    ['a whole-day event', { start: { date: '2026-12-15' }, end: { date: '2026-12-16' } }],
  ])('does not treat %s as a booking', async (_case, extra) => {
    const { calendar } = google({ body: event(extra) })
    expect(await calendar.find(me, 'abc')).toBeNull()
  })

  it('answers nothing for a booking that is gone and raises any other failure', async () => {
    expect(await google({ status: 404, body: {} }).calendar.find(me, 'abc')).toBeNull()
    await expect(google({ status: 410 }).calendar.remove(me, 'abc', false)).resolves.toBeUndefined()
    await expect(google({ status: 403, body: {} }).calendar.find(me, 'abc')).rejects.toThrow('403')
  })

  it('tells the guests when a meeting with guests changes', async () => {
    const { calls, calendar } = google({ body: event() })
    await calendar.change(me, 'abc', { endsAt: '2026-12-15T15:15:00.000Z' }, true)
    expect(calls[0]).toMatchObject({
      method: 'PATCH',
      body: { end: { dateTime: '2026-12-15T15:15:00.000Z' } },
    })
    expect(calls[0]?.url.searchParams.get('sendUpdates')).toBe('all')
  })

  it('lists only the bookings that carry the mark', async () => {
    const { calls, calendar } = google({
      body: { items: [event(), event({ id: 'other', extendedProperties: {} })] },
    })
    const bookings = await calendar.upcoming(me, '2026-12-15T14:00:00.000Z')
    expect(bookings.map((booking) => booking.id)).toEqual(['abc'])
    expect(calls[0]?.url.searchParams.get('privateExtendedProperty')).toBe('colmeiaRoomBooking=yes')
  })
})

describe('who organizes a meeting in a room', () => {
  const meeting = (extra: Record<string, unknown> = {}) => ({
    status: 'confirmed',
    start: { dateTime: '2026-12-15T11:00:00-03:00' },
    end: { dateTime: '2026-12-15T12:00:00-03:00' },
    organizer: { email: 'Nina@example.com' },
    creator: { email: me },
    attendees: [{ email: roomCalendar, self: true, responseStatus: 'accepted' }],
    ...extra,
  })

  it('brings the organizer and the time', () => {
    expect(roomOrganizerOf(meeting())).toEqual({
      email: 'nina@example.com',
      startsAt: '2026-12-15T14:00:00.000Z',
      endsAt: '2026-12-15T15:00:00.000Z',
    })
  })

  it('brings who created it when it lives in a shared calendar', () => {
    const shared = meeting({ organizer: { email: 'team@group.calendar.google.com' } })
    expect(roomOrganizerOf(shared)?.email).toBe(me)
  })

  it.each([
    ['a cancelled meeting', { status: 'cancelled' }],
    ['one the room declined', { attendees: [{ self: true, responseStatus: 'declined' }] }],
    ['an all-day one', { start: { date: '2026-12-15' }, end: { date: '2026-12-16' } }],
    ['a private one, which comes without people', { organizer: undefined, creator: undefined }],
  ])('leaves out %s', (_case, extra) => {
    expect(roomOrganizerOf(meeting(extra))).toBeNull()
  })

  it('reads each room as the calendar account, without the subject, and skips one that is not shared', async () => {
    const reads: { url: URL; token: string | null }[] = []
    const fetcher = (async (url: string, init?: RequestInit) => {
      if (!url.startsWith('https://www.googleapis.com/calendar/'))
        return Response.json({ access_token: 'exchanged', accessToken: 'room-token' })
      const read = { url: new URL(url), token: new Headers(init?.headers).get('authorization') }
      reads.push(read)
      if (read.url.pathname.includes(encodeURIComponent(otherRoom)))
        return new Response('{}', { status: 404 })
      return Response.json({ items: [meeting()] })
    }) as unknown as typeof fetch
    const calendar = createGoogleRoomCalendar({ federation }, fetcher, async () => ({
      accessKeyId: 'example',
      secretAccessKey: 'example',
      sessionToken: 'example',
    }))
    const found = await calendar.organizers(
      [roomCalendar, otherRoom],
      '2026-12-15T03:00:00.000Z',
      '2026-12-16T03:00:00.000Z',
    )
    expect(found.get(roomCalendar)).toMatchObject([{ email: 'nina@example.com' }])
    expect(found.get(otherRoom)).toEqual([])
    expect(reads.map(({ token }) => token)).toEqual(['Bearer room-token', 'Bearer room-token'])
    expect(reads[0]?.url.searchParams.get('fields')).not.toContain('summary')
  })
})

describe('own slot', () => {
  const slot = (from: number, to: number) => ({
    startsAt: `2026-12-15T${from}:00:00.000Z`,
    endsAt: `2026-12-15T${to}:00:00.000Z`,
  })

  it('takes the own meeting out of a busy block that holds more than one', () => {
    expect(withoutSlot([slot(10, 14), slot(16, 17)], slot(11, 12))).toEqual([
      slot(10, 11),
      slot(12, 14),
      slot(16, 17),
    ])
    expect(withoutSlot([slot(11, 12)], slot(11, 12))).toEqual([])
  })
})
