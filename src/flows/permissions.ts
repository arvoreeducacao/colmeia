import type { Viewer } from '../core/types.js'
import type { FlowApprover, FlowOwner, FlowRequest } from './model.js'
import { isPeopleTeam } from './policy.js'

export type RequestSubject = {
  personId: string | null
  requestedBy: string | null
  leaderChain: readonly string[]
  approverChain?: readonly string[]
  confidential?: boolean
  hiddenFromLeaders?: boolean
}

export function canManageTemplates(viewer: Viewer): boolean {
  return isPeopleTeam(viewer)
}

export function canDecide(viewer: Viewer, approver: FlowApprover, subject: RequestSubject): boolean {
  if (isPeopleTeam(viewer)) return true
  if (approver === 'leader') return (subject.approverChain ?? subject.leaderChain).includes(viewer.personId)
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
  const forPayroll =
    viewer.roles.includes('payroll') &&
    steps.some((step) => step.owner === 'payroll' || step.approval === 'payroll')
  if (forPayroll) return true
  if (subject.hiddenFromLeaders) return false
  if (subject.leaderChain.includes(viewer.personId)) return true
  return steps.some((step) => step.assigneeId === viewer.personId)
}

export function readsPeopleNotes(viewer: Viewer, subject: Pick<RequestSubject, 'confidential'>): boolean {
  return !subject.confidential || isPeopleTeam(viewer) || viewer.roles.includes('payroll')
}

export function requestShownTo(
  viewer: Viewer,
  request: FlowRequest,
  subject: Pick<RequestSubject, 'confidential'>,
): FlowRequest {
  const ownWords =
    subject.confidential && request.personId !== null && request.requestedBy === request.personId
  if (!ownWords || request.requestedBy === viewer.personId) return request
  if (isPeopleTeam(viewer) || viewer.roles.includes('payroll')) return request
  return {
    ...request,
    requestText: '',
    plan: request.plan ? { ...request.plan, summary: '', missing: [], templateReason: null } : null,
  }
}
