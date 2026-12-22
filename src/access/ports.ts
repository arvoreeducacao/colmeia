import type { Person, Position, Seniority, Team, TimelineEvent } from '../core/types.js'
import type { Grant } from './model.js'

export type AccessPeopleSource = {
  listPeople(): Promise<Person[]>
  listPositions(): Promise<Position[]>
}

export type PeopleRegistry = {
  listTeams(): Promise<Team[]>
  listSeniorities(): Promise<Seniority[]>
  upsertPerson(person: Person): Promise<Person>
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

export type ReadSystem = {
  id: string
  name: string
  icon: string
  state: 'off' | 'ok' | 'failed'
  readAt: string | null
  reason?: string | null
  accounts: number
  holders: ReadonlySet<string>
  heldAs?: ReadonlyMap<string, { account: string; by: 'email' | 'alias' | 'name' | 'login' }[]>
  strays: { label: string; name: string | null; kind: 'company' | 'outside' | 'service' }[]
}

export type UnregisteredAccount = {
  email: string
  name: string | null
  title: string | null
  since: string | null
  guest: boolean
}

export type AccountReadingSource = {
  view(people: readonly Person[]): ReadSystem[]
  unregistered?(people: readonly Person[]): UnregisteredAccount[]
}

export type AccessExecutor = {
  systemId: string
  removesWholeAccount?: boolean
  findsAccount?: boolean
  grant?(
    person: Person,
    options: { groups?: string[] },
  ): Promise<{ outcome: 'created' | 'existing'; accountRef: string }>
  revoke(
    person: Person,
    grant: Grant,
    options?: { leaving?: boolean },
  ): Promise<{ outcome: 'removed' | 'absent' }>
}

export const DAILY_LIMIT = 'daily_limit_reached'

export class ExecutorFailure extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message)
  }
}
