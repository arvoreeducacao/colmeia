import { isLeaderOf, type ReportingLines } from '../../core/org.js'
import type { Role, Viewer } from '../../core/types.js'

export const timeOffBackOffice: readonly Role[] = ['people_team', 'payroll']

export function canSeePersonTimeOff(viewer: Viewer, personId: string, lines: ReportingLines): boolean {
  if (viewer.personId === personId) return true
  if (viewer.roles.some((role) => timeOffBackOffice.includes(role))) return true
  return isLeaderOf(viewer.personId, personId, lines)
}
