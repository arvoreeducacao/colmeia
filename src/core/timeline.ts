import type { ReportingLines } from './org.js'
import { canRead } from './policy.js'
import type { TimelineEvent, Viewer } from './types.js'

export function visibleEvents(
  viewer: Viewer,
  personId: string,
  events: readonly TimelineEvent[],
  lines: ReportingLines,
): TimelineEvent[] {
  return events
    .filter((event) => event.personId === personId && canRead(viewer, personId, event.tier, lines))
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
}
