export type MessageTemplate = { name: string; language: string; params: string[] }

export type OutboundMessage = {
  channel: 'whatsapp' | 'email'
  to: string
  body: string
  subject?: string
  template?: MessageTemplate
  senderId?: string | null
  thread?: string | null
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

export type Calendar = {
  busy(personIds: string[], from: string, to: string): Promise<BusyInterval[]>
  createEvent(event: CalendarEventInput): Promise<{ eventId: string }>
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

export function createFakeCalendar(
  initialBusy: Record<string, BusyInterval[]> = {},
): Calendar & { events: (CalendarEventInput & { eventId: string })[] } {
  const busy = new Map(Object.entries(initialBusy).map(([id, intervals]) => [id, [...intervals]]))
  const events: (CalendarEventInput & { eventId: string })[] = []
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
      return { eventId }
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
  }
}
