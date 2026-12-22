import type { TrialKind } from '../flows/types.js'
import type { TrialResult } from './types.js'

export type MessageTemplate = { name: string; language: string; params: string[] }

export type OutboundMessage = {
  channel: 'whatsapp' | 'email'
  to: string
  body: string
  subject?: string
  template?: MessageTemplate
  senderId?: string | null
  thread?: string | null
  headers?: { name: string; value: string }[]
}

export class ChannelUnavailableError extends Error {
  constructor(readonly channel: OutboundMessage['channel']) {
    super(`the ${channel} channel is not configured`)
  }
}

export function createChannelMessenger(channels: {
  whatsapp?: CandidateMessenger
  email?: CandidateMessenger
}): CandidateMessenger {
  return {
    send(message) {
      const channel = channels[message.channel]
      if (!channel) throw new ChannelUnavailableError(message.channel)
      return channel.send(message)
    },
  }
}

export type CandidateMessenger = {
  send(message: OutboundMessage): Promise<{ externalId: string }>
}

export type BusyInterval = { start: string; end: string }

export type CalendarEventInput = {
  title: string
  description: string
  startsAt: string
  endsAt: string
  organizerPersonId: string
  attendeePersonIds: string[]
  guestEmails: string[]
}

export type CreatedEvent = { eventId: string; meetingUrl: string | null }

export type EventTime = { startsAt: string; endsAt: string; cancelled: boolean }

export type Calendar = {
  busy(personIds: string[], from: string, to: string): Promise<BusyInterval[]>
  createEvent(event: CalendarEventInput): Promise<CreatedEvent>
  meetingUrl(organizerPersonId: string, eventId: string): Promise<string | null>
  eventTime(organizerPersonId: string, eventId: string): Promise<EventTime | null>
}

export function createFakeMessenger(): CandidateMessenger & { sent: OutboundMessage[] } {
  const sent: OutboundMessage[] = []
  return {
    sent,
    async send(message) {
      sent.push(message)
      return { externalId: `fake-message-${sent.length}` }
    },
  }
}

export function createFakeCalendar(initialBusy: Record<string, BusyInterval[]> = {}): Calendar & {
  events: (CalendarEventInput & { eventId: string })[]
  move(eventId: string, startsAt: string, endsAt: string): void
  cancel(eventId: string): void
} {
  const busy = new Map(Object.entries(initialBusy).map(([id, intervals]) => [id, [...intervals]]))
  const events: (CalendarEventInput & { eventId: string })[] = []
  const cancelled = new Set<string>()
  return {
    events,
    async busy(personIds, from, to) {
      return personIds.flatMap((id) =>
        (busy.get(id) ?? []).filter((interval) => interval.end > from && interval.start < to),
      )
    },
    async createEvent(event) {
      const eventId = `fake-event-${events.length + 1}`
      events.push({ ...event, eventId })
      for (const id of event.attendeePersonIds) {
        busy.set(id, [...(busy.get(id) ?? []), { start: event.startsAt, end: event.endsAt }])
      }
      return { eventId, meetingUrl: `https://meet.example.com/${eventId}` }
    },
    async meetingUrl(_organizer, eventId) {
      return events.some((event) => event.eventId === eventId) ? `https://meet.example.com/${eventId}` : null
    },
    async eventTime(_organizer, eventId) {
      const event = events.find((e) => e.eventId === eventId)
      return event
        ? { startsAt: event.startsAt, endsAt: event.endsAt, cancelled: cancelled.has(eventId) }
        : null
    },
    move(eventId, startsAt, endsAt) {
      const event = events.find((e) => e.eventId === eventId)
      if (event) Object.assign(event, { startsAt, endsAt })
    },
    cancel(eventId) {
      cancelled.add(eventId)
    },
  }
}

export class CalendarUnavailableError extends Error {
  constructor() {
    super('the calendar is not configured')
  }
}

export function createUnavailableCalendar(): Calendar {
  return {
    async busy() {
      throw new CalendarUnavailableError()
    },
    async createEvent() {
      throw new CalendarUnavailableError()
    },
    async meetingUrl() {
      throw new CalendarUnavailableError()
    },
    async eventTime() {
      throw new CalendarUnavailableError()
    },
  }
}

export type TrialInviteInput = {
  kind: TrialKind
  reference: string
  name: string
  email: string | null
  phone: string | null
  openingId: string
  openingTitle: string
}

export type TrialInvite = { externalId: string; link: string; expiresAt: string }

export type TrialOutcome =
  | { status: 'pending' }
  | { status: 'done'; score: number; result: TrialResult }
  | { status: 'failed'; reason: string }

export type TrialProvider = {
  invite(input: TrialInviteInput): Promise<TrialInvite>
  outcome(kind: TrialKind, externalId: string): Promise<TrialOutcome>
}

export class TrialUnavailableError extends Error {
  constructor(readonly kind: TrialKind) {
    super(`the ${kind} trial is not configured`)
  }
}

export function createFakeTrials(): TrialProvider & {
  invites: TrialInviteInput[]
  outcomes: Map<string, TrialOutcome>
} {
  const invites: TrialInviteInput[] = []
  const outcomes = new Map<string, TrialOutcome>()
  return {
    invites,
    outcomes,
    async invite(input) {
      invites.push(input)
      return {
        externalId: `${input.kind}-${input.reference}`,
        link: `https://trials.example.com/${input.kind}/${invites.length}`,
        expiresAt: new Date(Date.parse('2026-12-16T13:00:00Z') + 7 * 24 * 60 * 60 * 1000).toISOString(),
      }
    },
    async outcome(_kind, externalId) {
      return outcomes.get(externalId) ?? { status: 'pending' }
    },
  }
}
