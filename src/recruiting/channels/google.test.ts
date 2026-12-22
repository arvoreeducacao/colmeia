import { generateKeyPairSync } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { createGoogleCalendar, loadGoogleCalendarConfig } from './google.js'

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const key = {
  client_email: 'calendar@example.iam.gserviceaccount.com',
  private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
}

function googleFake(responses: Record<string, unknown>) {
  const calls: { url: string; body: string; auth?: string }[] = []
  const fetcher = (async (url: string, init: RequestInit) => {
    calls.push({
      url,
      body: String(init.body),
      auth: (init.headers as Record<string, string>).authorization,
    })
    const match = Object.keys(responses).find((prefix) => url.startsWith(prefix))
    return new Response(JSON.stringify(match ? responses[match] : {}), { status: match ? 200 : 404 })
  }) as unknown as typeof fetch
  return { calls, fetcher }
}

const emails: Record<string, string> = { p1: 'otavio@example.com', p2: 'thaliny@example.com' }

describe('google calendar channel', () => {
  it('turns on with the service account key', () => {
    expect(loadGoogleCalendarConfig({})).toBeUndefined()
    expect(loadGoogleCalendarConfig({ GOOGLE_SERVICE_ACCOUNT_KEY: JSON.stringify(key) })).toEqual({ key })
  })

  it('leaves the stored key alone when the calendar has its own identity', () => {
    const federation = {
      provider: 'projects/1/locations/global/workloadIdentityPools/pool/providers/aws',
      serviceAccount: 'calendar@example.iam.gserviceaccount.com',
    }
    expect(
      loadGoogleCalendarConfig({
        GOOGLE_SERVICE_ACCOUNT_KEY: JSON.stringify(key),
        GOOGLE_CALENDAR_PROVIDER: federation.provider,
        GOOGLE_CALENDAR_SERVICE_ACCOUNT: federation.serviceAccount,
      }),
    ).toEqual({ federation })
  })

  it('reads the busy times of the interviewers and books the event as the opening owner with a meeting link', async () => {
    const { calls, fetcher } = googleFake({
      'https://oauth2.googleapis.com/token': { access_token: 'access', expires_in: 3600 },
      'https://www.googleapis.com/calendar/v3/freeBusy': {
        calendars: {
          'otavio@example.com': { busy: [{ start: '2026-12-16T15:00:00Z', end: '2026-12-16T16:00:00Z' }] },
          'thaliny@example.com': { busy: [] },
        },
      },
      'https://www.googleapis.com/calendar/v3/calendars/primary/events': {
        id: 'event-1',
        hangoutLink: 'https://meet.google.com/abc-defg-hij',
      },
    })
    const calendar = createGoogleCalendar({ key }, async (id) => emails[id], fetcher)
    expect(
      await calendar.busy(['p1', 'p2', 'unknown'], '2026-12-16T00:00:00Z', '2026-12-17T00:00:00Z'),
    ).toEqual([{ start: '2026-12-16T15:00:00Z', end: '2026-12-16T16:00:00Z' }])
    const created = await calendar.createEvent({
      title: 'Conversa com líder',
      organizerPersonId: 'p2',
      description: 'Resumo',
      startsAt: '2026-12-16T17:00:00Z',
      endsAt: '2026-12-16T17:45:00Z',
      attendeePersonIds: ['p1'],
      guestEmails: ['camila@example.com'],
    })
    expect(created).toEqual({ eventId: 'event-1', meetingUrl: 'https://meet.google.com/abc-defg-hij' })
    const subjects = calls
      .filter((c) => c.url.startsWith('https://oauth2'))
      .map((c) => {
        const assertion = new URLSearchParams(c.body).get('assertion') ?? ''
        return JSON.parse(Buffer.from(assertion.split('.')[1] ?? '', 'base64url').toString())
      })
    expect(subjects).toMatchObject([
      { iss: key.client_email, sub: 'otavio@example.com' },
      { iss: key.client_email, sub: 'thaliny@example.com' },
    ])
    expect(JSON.parse(calls.find((c) => c.url.endsWith('/freeBusy'))?.body ?? '{}').items).toEqual([
      { id: 'otavio@example.com' },
      { id: 'thaliny@example.com' },
    ])
    const event = calls.at(-1)
    expect(event?.url).toContain('conferenceDataVersion=1&sendUpdates=all')
    expect(event?.auth).toBe('Bearer access')
    expect(JSON.parse(event?.body ?? '{}')).toMatchObject({
      summary: 'Conversa com líder',
      attendees: [{ email: 'otavio@example.com' }, { email: 'camila@example.com' }],
      conferenceData: { createRequest: { conferenceSolutionKey: { type: 'hangoutsMeet' } } },
    })
  })

  it('finds the meeting link of an event the organizer already booked', async () => {
    const { calls, fetcher } = googleFake({
      'https://oauth2.googleapis.com/token': { access_token: 'access', expires_in: 3600 },
      'https://www.googleapis.com/calendar/v3/calendars/primary/events/event-7': {
        id: 'event-7',
        conferenceData: {
          entryPoints: [{ entryPointType: 'video', uri: 'https://meet.google.com/xyz-abcd-efg' }],
        },
      },
    })
    const calendar = createGoogleCalendar({ key }, async (id) => emails[id], fetcher)
    expect(await calendar.meetingUrl('p2', 'event-7')).toBe('https://meet.google.com/xyz-abcd-efg')
    expect(calls.at(-1)?.body).toBe('undefined')
    expect(await calendar.meetingUrl('unknown', 'event-7')).toBeNull()
  })

  it('refuses to schedule when an agenda cannot be read', async () => {
    const { fetcher } = googleFake({
      'https://oauth2.googleapis.com/token': { access_token: 'access', expires_in: 3600 },
      'https://www.googleapis.com/calendar/v3/freeBusy': {
        calendars: { 'otavio@example.com': { errors: [{ reason: 'notFound' }] } },
      },
    })
    const calendar = createGoogleCalendar({ key }, async (id) => emails[id], fetcher)
    await expect(calendar.busy(['p1'], '2026-12-16T00:00:00Z', '2026-12-17T00:00:00Z')).rejects.toThrow(
      'could not read',
    )
  })
})
