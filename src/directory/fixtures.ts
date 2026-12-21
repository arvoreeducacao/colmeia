import type { Person, Team } from '../core/types.js'

let counter = 0
const uuid = () => `00000000-0000-4000-8000-${String(++counter).padStart(12, '0')}`

export function team(name: string, parent: Team | null = null): Team {
  return { id: uuid(), name, parentId: parent?.id ?? null, leadId: null }
}

export function person(
  workEmail: string,
  options: { team?: Team | null; leader?: Person | null; status?: Person['status'] } = {},
): Person {
  return {
    id: uuid(),
    name: workEmail.split('@')[0] ?? 'someone',
    preferredName: null,
    workEmail,
    positionId: null,
    teamId: options.team?.id ?? null,
    leaderId: options.leader?.id ?? null,
    status: options.status ?? 'active',
    startDate: null,
    endDate: null,
  }
}

export const sourceOf = (people: Person[], teams: Team[]) => ({
  listPeople: async () => people,
  listTeams: async () => teams,
})
