import { FieldReadDenied, personFieldTier } from '../core/fields.js'
import type { ReportingLines } from '../core/org.js'
import { canRead } from '../core/policy.js'
import { visibleEvents } from '../core/timeline.js'
import type { Person, TimelineEvent, Viewer } from '../core/types.js'
import { inMemoryOrgSource, type OrgData, type OrgSource } from '../org/source.js'

export type ProfileSource = OrgSource & {
  getPerson(id: string): Promise<Person | undefined>
  listEvents(viewer: Viewer, personId: string): Promise<TimelineEvent[]>
  readField(viewer: Viewer, personId: string, field: string, purpose: string): Promise<string | null>
  reviseField(
    viewer: Viewer,
    personId: string,
    field: string,
    purpose: string,
    revise: (current: string | null) => string | null,
  ): Promise<string | null>
  writeField(personId: string, field: string, value: string | null): Promise<void>
  appendEvent(event: Omit<TimelineEvent, 'id'>): Promise<TimelineEvent>
}

export type FieldValue = { personId: string; field: string; value: string }

export type FieldRead = { viewerId: string; personId: string; field: string; purpose: string }

export type ProfileData = OrgData & { events: TimelineEvent[]; fields: FieldValue[] }

export function reportingLines(people: readonly Person[]): ReportingLines {
  return new Map(people.map((person) => [person.id, person.leaderId]))
}

export function inMemoryProfileSource(data: ProfileData): ProfileSource & { reads: FieldRead[] } {
  const reads: FieldRead[] = []
  const lines = reportingLines(data.people)
  const slotOf = (personId: string, field: string) =>
    data.fields.findIndex((entry) => entry.personId === personId && entry.field === field)
  const read = (viewer: Viewer, personId: string, field: string, purpose: string) => {
    const tier = personFieldTier(field)
    if (!tier || !canRead(viewer, personId, tier, lines)) throw new FieldReadDenied(field)
    reads.push({ viewerId: viewer.personId, personId, field, purpose })
    return data.fields[slotOf(personId, field)]?.value ?? null
  }
  const write = (personId: string, field: string, value: string | null) => {
    const slot = slotOf(personId, field)
    if (slot >= 0) data.fields.splice(slot, 1)
    if (value !== null) data.fields.push({ personId, field, value })
  }
  return {
    ...inMemoryOrgSource(data),
    reads,
    getPerson: async (id) => data.people.find((person) => person.id === id),
    listEvents: async (viewer, personId) => visibleEvents(viewer, personId, data.events, lines),
    readField: async (viewer, personId, field, purpose) => read(viewer, personId, field, purpose),
    reviseField: async (viewer, personId, field, purpose, revise) => {
      const next = revise(read(viewer, personId, field, purpose))
      write(personId, field, next)
      return next
    },
    writeField: async (personId, field, value) => write(personId, field, value),
    appendEvent: async (input) => {
      const event = { ...input, id: globalThis.crypto.randomUUID() }
      data.events.push(event)
      return event
    },
  }
}
