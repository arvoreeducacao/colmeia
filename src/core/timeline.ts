import { isLeaderOf, type ReportingLines } from './org.js'
import { canRead, canReadDevelopmentSummary } from './policy.js'
import type { TimelineEvent, Viewer } from './types.js'

function canReadFeedbackLine(
  viewer: Viewer,
  event: TimelineEvent,
  lines: ReportingLines,
  givenRefs: ReadonlySet<string>,
): boolean {
  return (
    viewer.roles.includes('people_team') ||
    viewer.personId === event.personId ||
    lines.get(event.personId) === viewer.personId ||
    (event.ref !== null && givenRefs.has(event.ref))
  )
}

function canReadTimeOffLine(viewer: Viewer, personId: string, lines: ReportingLines): boolean {
  return (
    viewer.personId === personId ||
    viewer.roles.includes('people_team') ||
    viewer.roles.includes('payroll') ||
    isLeaderOf(viewer.personId, personId, lines)
  )
}

function canReadEvent(
  viewer: Viewer,
  event: TimelineEvent,
  lines: ReportingLines,
  givenRefs: ReadonlySet<string>,
): boolean {
  if (event.type === 'feedback_given' && !canReadFeedbackLine(viewer, event, lines, givenRefs)) return false
  if (event.type === 'time_off_approved' && !canReadTimeOffLine(viewer, event.personId, lines)) return false
  if (event.tier === 'development') return canReadDevelopmentSummary(viewer, event.personId, lines)
  return canRead(viewer, event.personId, event.tier, lines)
}

export function visibleEvents(
  viewer: Viewer,
  personId: string,
  events: readonly TimelineEvent[],
  lines: ReportingLines,
  givenRefs: ReadonlySet<string> = new Set(),
): TimelineEvent[] {
  return events
    .filter((event) => event.personId === personId && canReadEvent(viewer, event, lines, givenRefs))
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
}
