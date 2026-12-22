import type { Person, Team } from '../core/types.js'

export type DirectoryEntry = { email: string; area: string | null; managerEmail: string | null }

export type DirectorySource = {
  listPeople(): Promise<Person[]>
  listTeams(): Promise<Team[]>
}

const present = (person: Person | undefined): person is Person =>
  person !== undefined && person.status !== 'offboarded'

const emailOf = (person: Person) => person.workEmail.trim().toLowerCase()

const nameKey = (name: string) => name.trim().toLowerCase()

export function areaOf(
  teamId: string | null,
  teams: readonly Team[],
  groupingTeams: readonly string[] = [],
): string | null {
  const byId = new Map(teams.map((team) => [team.id, team]))
  const path: Team[] = []
  let current = teamId ? byId.get(teamId) : undefined
  while (current && !path.includes(current)) {
    path.unshift(current)
    current = current.parentId ? byId.get(current.parentId) : undefined
  }
  const [top, ...below] = path
  if (!top) return null
  const grouping = new Set(groupingTeams.map(nameKey))
  const area = below.find((team) => !grouping.has(nameKey(team.name))) ?? below.at(-1) ?? top
  return area.name.trim() || null
}

export function directoryEntryOf(
  person: Person,
  people: readonly Person[],
  teams: readonly Team[],
  groupingTeams: readonly string[] = [],
): DirectoryEntry {
  const leader = person.leaderId ? people.find((candidate) => candidate.id === person.leaderId) : undefined
  return {
    email: emailOf(person),
    area: areaOf(person.teamId, teams, groupingTeams),
    managerEmail: present(leader) ? emailOf(leader) : null,
  }
}

export function directoryEntries(
  people: readonly Person[],
  teams: readonly Team[],
  groupingTeams: readonly string[] = [],
): DirectoryEntry[] {
  return people.filter(present).map((person) => directoryEntryOf(person, people, teams, groupingTeams))
}
