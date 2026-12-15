import type { ReportingLines } from '../core/org.js'
import type { Person, TimelineEvent } from '../core/types.js'

export type PeopleDirectory = {
  listPeople(filter?: { teamId?: string }): Promise<Person[]>
  reportingLines(): Promise<ReportingLines>
}

export type NewTimelineEvent = Omit<TimelineEvent, 'id'> & { id?: string }

export type TimelineWriter = {
  appendEvent(event: NewTimelineEvent): Promise<TimelineEvent>
}
