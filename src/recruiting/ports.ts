export type OutboundMessage = { channel: 'whatsapp' | 'email'; to: string; body: string; subject?: string }

export type CandidateMessenger = {
  send(message: OutboundMessage): Promise<{ externalId: string }>
}

export type BusyInterval = { start: string; end: string }

export type CalendarEventInput = {
  title: string
  description: string
  startsAt: string
  endsAt: string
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
