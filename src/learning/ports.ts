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

export type LessonFiles = {
  link(key: string): Promise<string>
  read(key: string): Promise<string>
}

export type TrackEmailStatus = 'idle' | 'running' | 'paused' | 'finished'

export type EmailFunnel = {
  planned: number
  sent: number
  clicked: number | null
  submitted: number | null
  reported: number | null
}

export type TrackEmailSummary = {
  status: TrackEmailStatus
  round: number
  startedAt: string | null
  nextSendAt: string | null
  nextRoundAt: string | null
  funnel: EmailFunnel
}

export type OwnBaitResult = 'clicked' | 'submitted' | 'reported'

export type OwnBait = { theme: string; result: OwnBaitResult; at: string }

export type BaitReport = { clues: string[]; first: boolean }

export type TrackEmailsPort = {
  ownBaits(personId: string): Promise<OwnBait[]>
  summary(trackId: string): Promise<TrackEmailSummary>
  locked(trackId: string): Promise<boolean>
}
