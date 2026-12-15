import type { Person, Position, Team, TimelineEvent } from '../core/types.js'

export type LearningPeopleSource = {
  listPeople(): Promise<Person[]>
  listTeams?(): Promise<Team[]>
  listPositions?(): Promise<Position[]>
}

export type NewTimelineEvent = Omit<TimelineEvent, 'id'> & { id?: string }

export type TimelineWriter = {
  appendEvent(event: NewTimelineEvent): Promise<TimelineEvent>
}
