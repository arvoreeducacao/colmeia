import type { ReportingLines } from './org.js'
import { canRead, canReadDevelopmentSummary } from './policy.js'
import type { TimelineEvent, Viewer } from './types.js'

function canReadEvent(viewer: Viewer, event: TimelineEvent, lines: ReportingLines): boolean {
  if (event.tier === 'development') return canReadDevelopmentSummary(viewer, event.personId, lines)
  return canRead(viewer, event.personId, event.tier, lines)
}

export function visibleEvents(
  viewer: Viewer,
  personId: string,
  events: readonly TimelineEvent[],
  lines: ReportingLines,
): TimelineEvent[] {
  return events
    .filter((event) => event.personId === personId && canReadEvent(viewer, event, lines))
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
}
