import { isLeaderOf, type ReportingLines } from './org.js'
import type { Person, Role, Viewer } from './types.js'

const leaveReaders: readonly Role[] = ['people_team', 'payroll']

export function canSeeLeave(viewer: Viewer, personId: string, lines: ReportingLines): boolean {
  return (
    viewer.personId === personId ||
    viewer.roles.some((role) => leaveReaders.includes(role)) ||
    isLeaderOf(viewer.personId, personId, lines)
  )
}

export function asSeenBy(viewer: Viewer, people: readonly Person[]): Person[] {
  const lines: ReportingLines = new Map(people.map((person) => [person.id, person.leaderId]))
  return people.map((person) =>
    person.status === 'on_leave' && !canSeeLeave(viewer, person.id, lines)
      ? { ...person, status: 'active' }
      : person,
  )
}
