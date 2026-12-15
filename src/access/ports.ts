import type { Person, Position, TimelineEvent } from '../core/types.js'

export type AccessPeopleSource = {
  listPeople(): Promise<Person[]>
  listPositions(): Promise<Position[]>
}

export type NewTimelineEvent = Omit<TimelineEvent, 'id'> & { id?: string }

export type TimelineWriter = {
  appendEvent(event: NewTimelineEvent): Promise<TimelineEvent>
}

export type PersonChanges = {
  on(
    event: 'person.created' | 'person.updated' | 'person.offboarded',
    listener: (person: Person) => void,
  ): unknown
}
