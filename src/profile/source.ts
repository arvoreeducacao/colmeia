import type { ReportingLines } from '../core/org.js'
import { canRead } from '../core/policy.js'
import { visibleEvents } from '../core/timeline.js'
import type { Person, TimelineEvent, Viewer } from '../core/types.js'
import { inMemoryOrgSource, type OrgData, type OrgSource } from '../org/source.js'
import { profileFieldTier } from './fields.js'

export type ProfileSource = OrgSource & {
  getPerson(id: string): Promise<Person | undefined>
  listEvents(viewer: Viewer, personId: string): Promise<TimelineEvent[]>
  readField(viewer: Viewer, personId: string, field: string, purpose: string): Promise<string | null>
}

export type FieldValue = { personId: string; field: string; value: string }

export type FieldRead = { viewerId: string; personId: string; field: string; purpose: string }

export type ProfileData = OrgData & { events: TimelineEvent[]; fields: FieldValue[] }

export class FieldReadDenied extends Error {
  constructor(field: string) {
    super(`field read denied: ${field}`)
    this.name = 'FieldReadDenied'
  }
}

export function reportingLines(people: readonly Person[]): ReportingLines {
  return new Map(people.map((person) => [person.id, person.leaderId]))
}

export function inMemoryProfileSource(data: ProfileData): ProfileSource & { reads: FieldRead[] } {
  const reads: FieldRead[] = []
  const lines = reportingLines(data.people)
  return {
    ...inMemoryOrgSource(data),
    reads,
    getPerson: async (id) => data.people.find((person) => person.id === id),
    listEvents: async (viewer, personId) => visibleEvents(viewer, personId, data.events, lines),
    readField: async (viewer, personId, field, purpose) => {
      const tier = profileFieldTier(field)
      if (!tier || !canRead(viewer, personId, tier, lines)) throw new FieldReadDenied(field)
      reads.push({ viewerId: viewer.personId, personId, field, purpose })
      return data.fields.find((entry) => entry.personId === personId && entry.field === field)?.value ?? null
    },
  }
}
