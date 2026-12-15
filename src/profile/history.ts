import { z } from 'zod'
import { canRead } from '../core/policy.js'
import { type Tier, type TimelineEventType, timelineEventSchema, type Viewer } from '../core/types.js'
import { type ProfileSource, reportingLines } from './source.js'

export const historyParts = ['positions', 'reviews'] as const
export const historyPartSchema = z.enum(historyParts)
export type HistoryPart = z.infer<typeof historyPartSchema>

export const historyRules: Record<HistoryPart, { tier: Tier; types: readonly TimelineEventType[] }> = {
  positions: { tier: 'general', types: ['hired', 'position_changed', 'team_changed', 'leader_changed'] },
  reviews: { tier: 'development', types: ['review_signed'] },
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
  if (!canRead(viewer, personId, rule.tier, reportingLines(people))) return { status: 'forbidden' }
  const events = (await source.listEvents(viewer, personId)).filter((event) =>
    rule.types.includes(event.type),
  )
  return { status: 'ok', history: { part, events } }
}
