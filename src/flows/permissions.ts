import type { Viewer } from '../core/types.js'
import type { FlowApprover, FlowOwner } from './model.js'
import { isPeopleTeam } from './policy.js'

export type RequestSubject = {
  personId: string | null
  requestedBy: string | null
  leaderChain: readonly string[]
  confidential?: boolean
}

export function canManageTemplates(viewer: Viewer): boolean {
  return isPeopleTeam(viewer)
}

export function canDecide(viewer: Viewer, approver: FlowApprover, subject: RequestSubject): boolean {
  if (isPeopleTeam(viewer)) return true
  if (approver === 'leader') return subject.leaderChain.includes(viewer.personId)
  if (approver === 'payroll') return viewer.roles.includes('payroll')
  return false
}

export function canDoStep(
  viewer: Viewer,
  owner: FlowOwner,
  subject: RequestSubject,
  assigneeId: string | null,
): boolean {
  if (isPeopleTeam(viewer)) return true
  if (assigneeId && assigneeId === viewer.personId && owner !== 'agent') return true
  if (owner === 'leader') return subject.leaderChain.includes(viewer.personId)
  if (owner === 'payroll') return viewer.roles.includes('payroll')
  if (owner === 'person') return subject.personId === viewer.personId
  return false
}

export function canFollowRequest(
  viewer: Viewer,
  subject: RequestSubject,
  steps: readonly { owner: FlowOwner; approval: FlowApprover | null; assigneeId: string | null }[],
): boolean {
  if (isPeopleTeam(viewer)) return true
  if (subject.requestedBy === viewer.personId) return true
  if (subject.personId === viewer.personId && !subject.confidential) return true
  if (subject.leaderChain.includes(viewer.personId)) return true
  return steps.some(
    (step) =>
      step.assigneeId === viewer.personId ||
      (viewer.roles.includes('payroll') && (step.owner === 'payroll' || step.approval === 'payroll')),
  )
}
