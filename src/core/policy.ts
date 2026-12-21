import { isLeaderOf, type ReportingLines } from './org.js'
import type { Role, Tier, Viewer } from './types.js'

const readersByTier: Record<Tier, { self: boolean; leaders: boolean; roles: readonly Role[] }> = {
  general: {
    self: true,
    leaders: true,
    roles: ['employee', 'people_team', 'payroll', 'listening_recipient', 'admin'],
  },
  personal: { self: true, leaders: false, roles: ['people_team', 'payroll'] },
  pay: { self: true, leaders: false, roles: ['payroll'] },
  health: { self: true, leaders: false, roles: ['payroll'] },
  self_declared: { self: true, leaders: false, roles: [] },
  development: { self: true, leaders: true, roles: [] },
  listening: { self: false, leaders: false, roles: ['listening_recipient'] },
}

const agentFields: Readonly<Record<string, readonly string[]>> = {
  admission: ['salary', 'cpf', 'address'],
  recruiting: ['personal_email', 'phone'],
  access: ['personal_email'],
}

export function canAgentRead(agent: string, field: string): boolean {
  return agentFields[agent]?.includes(field) ?? false
}

export function canRead(viewer: Viewer, subjectId: string, tier: Tier, lines: ReportingLines): boolean {
  const rule = readersByTier[tier]
  if (rule.roles.some((role) => viewer.roles.includes(role))) return true
  if (rule.self && viewer.personId === subjectId) return true
  if (rule.leaders && isLeaderOf(viewer.personId, subjectId, lines)) return true
  return false
}

export function canReadConversation(viewer: Viewer, participantIds: readonly string[]): boolean {
  return participantIds.includes(viewer.personId)
}

export function canReadDevelopmentSummary(viewer: Viewer, subjectId: string, lines: ReportingLines): boolean {
  return viewer.roles.includes('people_team') || canRead(viewer, subjectId, 'development', lines)
}

export function canReadAssessment(viewer: Viewer, subjectId: string, lines: ReportingLines): boolean {
  if (viewer.personId === subjectId) return false
  return canReadDevelopmentSummary(viewer, subjectId, lines)
}
