import { z } from 'zod'
import type { ReportingLines } from '../core/org.js'
import { canRead, canReadDevelopmentSummary } from '../core/policy.js'
import { type Tier, type TimelineEventType, timelineEventSchema, type Viewer } from '../core/types.js'
import { type ProfileSource, reportingLines } from './source.js'

export const historyParts = ['positions', 'reviews'] as const
export const historyPartSchema = z.enum(historyParts)
export type HistoryPart = z.infer<typeof historyPartSchema>

type HistoryRule = {
  tier: Tier
  types: readonly TimelineEventType[]
  canView: (viewer: Viewer, subjectId: string, lines: ReportingLines) => boolean
}

export const historyRules: Record<HistoryPart, HistoryRule> = {
  positions: {
    tier: 'general',
    types: ['hired', 'position_changed', 'team_changed', 'leader_changed'],
    canView: (viewer, subjectId, lines) => canRead(viewer, subjectId, 'general', lines),
  },
  reviews: {
    tier: 'development',
    types: ['review_signed'],
    canView: canReadDevelopmentSummary,
  },
}

export const historySchema = z.object({
  part: historyPartSchema,
  events: z.array(timelineEventSchema),
})
export type History = z.infer<typeof historySchema>

export type HistoryResult = { status: 'ok'; history: History } | { status: 'not_found' | 'forbidden' }

export async function loadHistory(input: {
  source: ProfileSource
  viewer: Viewer
  personId: string
  part: HistoryPart
}): Promise<HistoryResult> {
  const { source, viewer, personId, part } = input
  const people = await source.listPeople()
  if (!people.some((person) => person.id === personId)) return { status: 'not_found' }
  const rule = historyRules[part]
  if (!rule.canView(viewer, personId, reportingLines(people))) return { status: 'forbidden' }
  const events = (await source.listEvents(viewer, personId)).filter((event) =>
    rule.types.includes(event.type),
  )
  return { status: 'ok', history: { part, events } }
}
