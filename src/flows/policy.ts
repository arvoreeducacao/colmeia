import type { Viewer } from '../core/types.js'
import type { StepOwner } from './types.js'

export type FlowSubject = {
  leaderId: string | null
  isLeaderAbove: boolean
}

export function isPeopleTeam(viewer: Viewer): boolean {
  return viewer.roles.includes('people_team') || viewer.roles.includes('admin')
}

export function canAct(viewer: Viewer, owner: StepOwner, subject: FlowSubject): boolean {
  if (isPeopleTeam(viewer)) return true
  if (owner === 'leader') return viewer.personId === subject.leaderId || subject.isLeaderAbove
  return false
}

export function canFollow(viewer: Viewer, subject: FlowSubject & { requestedBy: string | null }): boolean {
  return isPeopleTeam(viewer) || viewer.personId === subject.requestedBy || canAct(viewer, 'leader', subject)
}
