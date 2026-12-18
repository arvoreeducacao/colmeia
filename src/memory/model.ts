import { z } from 'zod'
import type { Person, TimelineEvent } from '../core/types.js'

export const noteKinds = ['moment', 'preference', 'profile', 'history'] as const
export type NoteKind = (typeof noteKinds)[number]

export const noteSources = ['people_team', 'person', 'agent'] as const
export type NoteSource = (typeof noteSources)[number]

export const refusalReasons = ['health', 'pay', 'listening', 'survey', 'one_on_one'] as const
export type RefusalReason = (typeof refusalReasons)[number]

export const NOTE_FIELD = 'memory_note'
export const MAX_NOTE_LENGTH = 280
export const MAX_BRIEF_LENGTH = 400
export const MAX_NOTES_PER_PERSON = 60
export const UNDO_MS = 24 * 60 * 60 * 1000
export const FIRST_MONTH_DAYS = 30
export const PROBATION_DAYS = 90
export const RECENT_CHANGE_DAYS = 60

export const noteInputSchema = z.object({
  kind: z.enum(noteKinds),
  text: z.string().trim().min(2).max(MAX_NOTE_LENGTH),
})
export type NoteInput = z.infer<typeof noteInputSchema>

export type MemoryNote = {
  id: string
  kind: NoteKind
  text: string
  source: NoteSource
  author: { id: string; name: string } | null
  createdAt: string
}

export type MomentFact =
  | { kind: 'arriving'; on: string }
  | { kind: 'first_month'; since: string }
  | { kind: 'tenure'; since: string }
  | { kind: 'probation'; until: string }
  | { kind: 'team_changed'; on: string }
  | { kind: 'position_changed'; on: string }

export type MemoryView = {
  person: { id: string; name: string; preferredName: string | null }
  self: boolean
  moment: MomentFact[]
  notes: MemoryNote[]
}

const DAY_MS = 24 * 60 * 60 * 1000

const dayOf = (date: string) => Date.parse(`${date.slice(0, 10)}T00:00:00Z`)

export const addDays = (date: string, days: number) =>
  new Date(dayOf(date) + days * DAY_MS).toISOString().slice(0, 10)

const daysBetween = (from: string, to: string) => Math.round((dayOf(to) - dayOf(from)) / DAY_MS)

const changeTypes = new Set<TimelineEvent['type']>(['team_changed', 'position_changed'])

export function momentOf(
  person: Pick<Person, 'status' | 'startDate'>,
  events: readonly Pick<TimelineEvent, 'type' | 'occurredAt' | 'tier'>[],
  today: string,
): MomentFact[] {
  if (person.status === 'offboarded' || !person.startDate) return []
  const start = person.startDate
  const days = daysBetween(start, today)
  if (days < 0) return [{ kind: 'arriving', on: start }]
  const facts: MomentFact[] = [
    days < FIRST_MONTH_DAYS ? { kind: 'first_month', since: start } : { kind: 'tenure', since: start },
  ]
  if (days < PROBATION_DAYS) facts.push({ kind: 'probation', until: addDays(start, PROBATION_DAYS - 1) })
  if (days < FIRST_MONTH_DAYS) return facts
  const change = events
    .filter((event) => event.tier === 'general' && changeTypes.has(event.type))
    .filter((event) => {
      const age = daysBetween(event.occurredAt, today)
      return age >= 0 && age <= RECENT_CHANGE_DAYS
    })
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))[0]
  if (change)
    facts.push({
      kind: change.type === 'team_changed' ? 'team_changed' : 'position_changed',
      on: change.occurredAt.slice(0, 10),
    })
  return facts
}
