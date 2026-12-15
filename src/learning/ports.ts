import type { Person, TimelineEvent } from '../core/types.js'

export type LearningPeopleSource = {
  listPeople(): Promise<Person[]>
}

export type NewTimelineEvent = Omit<TimelineEvent, 'id'> & { id?: string }

export type TimelineWriter = {
  appendEvent(event: NewTimelineEvent): Promise<TimelineEvent>
}
