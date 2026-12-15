import type { Person, Position, Team } from '../core/types.js'

export type OrgSource = {
  listPeople(): Promise<Person[]>
  listTeams(): Promise<Team[]>
  listPositions(): Promise<Position[]>
}

export type OrgData = { people: Person[]; teams: Team[]; positions: Position[] }

export function inMemoryOrgSource(data: OrgData): OrgSource {
  return {
    listPeople: async () => data.people,
    listTeams: async () => data.teams,
    listPositions: async () => data.positions,
  }
}
