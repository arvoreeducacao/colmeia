import type { Person, Team } from '../core/types.js'

export type DirectoryEntry = { email: string; area: string | null; managerEmail: string | null }

export type DirectorySource = {
  listPeople(): Promise<Person[]>
  listTeams(): Promise<Team[]>
}

const present = (person: Person | undefined): person is Person =>
  person !== undefined && person.status !== 'offboarded'

const emailOf = (person: Person) => person.workEmail.trim().toLowerCase()

export function areaOf(teamId: string | null, teams: readonly Team[]): string | null {
  if (!teamId) return null
  const byId = new Map(teams.map((team) => [team.id, team]))
  const seen = new Set<string>()
  let current = byId.get(teamId)
  if (!current) return null
  for (;;) {
    seen.add(current.id)
    const parent = current.parentId ? byId.get(current.parentId) : undefined
    if (!parent || seen.has(parent.id)) break
    const grandparent = parent.parentId ? byId.get(parent.parentId) : undefined
    if (!grandparent || seen.has(grandparent.id)) break
    current = parent
  }
  return current.name.trim() || null
}

export function directoryEntryOf(
  person: Person,
  people: readonly Person[],
  teams: readonly Team[],
): DirectoryEntry {
  const leader = person.leaderId ? people.find((candidate) => candidate.id === person.leaderId) : undefined
  return {
    email: emailOf(person),
    area: areaOf(person.teamId, teams),
    managerEmail: present(leader) ? emailOf(leader) : null,
  }
}

export function directoryEntries(people: readonly Person[], teams: readonly Team[]): DirectoryEntry[] {
  return people.filter(present).map((person) => directoryEntryOf(person, people, teams))
}

export function lookupEntry(
  email: string,
  people: readonly Person[],
  teams: readonly Team[],
): { person: DirectoryEntry | null; reports: string[] } {
  const wanted = email.trim().toLowerCase()
  const person = people.find((candidate) => present(candidate) && emailOf(candidate) === wanted)
  if (!person) return { person: null, reports: [] }
  const reports = people
    .filter((candidate) => present(candidate) && candidate.leaderId === person.id)
    .map(emailOf)
    .sort()
  return { person: directoryEntryOf(person, people, teams), reports }
}
