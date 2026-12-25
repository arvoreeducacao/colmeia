import type { Profile } from '../../../../src/profile/profile.js'
import { interpolate } from '../../i18n/format.js'
import type { TrackPath } from '../learning/api.js'
import { messages } from './messages.js'

const text = messages.journey.history

const milestones: ReadonlySet<Profile['events'][number]['type']> = new Set([
  'hired',
  'admission_completed',
  'position_changed',
  'team_changed',
  'leader_changed',
  'review_signed',
  'track_completed',
])

export type Milestone = { id: string; date: string; text: string }
export type MilestoneYear = { year: string; milestones: Milestone[] }

const partsOf = (summary: string) =>
  summary
    .replace(/\s*\([^)]*\)\s*$/, '')
    .split(' · ')
    .map((part) => part.trim())

const labelOf = (part: string) => /^([^:]{1,30}): /.exec(part)?.[1] ?? null

export function ownMilestones({ person, events }: Pick<Profile, 'person' | 'events'>): Milestone[] {
  const held = new Map<string, string>()
  const kept: Milestone[] = []
  const dated = [...events]
    .filter((event) => milestones.has(event.type))
    .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt))
  for (const event of dated) {
    const date = event.occurredAt.slice(0, 10)
    if (event.type !== 'position_changed') {
      kept.push({ id: event.id, date, text: event.summary })
      continue
    }
    const changed = partsOf(event.summary).filter((part) => {
      const label = labelOf(part)
      return label === null || held.get(label) !== part
    })
    for (const part of changed) held.set(labelOf(part) ?? part, part)
    if (changed.length > 0) kept.push({ id: event.id, date, text: changed.join(' · ') })
  }
  if (person.startDate && !person.arriving)
    kept.push({ id: 'start', date: person.startDate, text: text.joined })
  return kept.sort((a, b) => b.date.localeCompare(a.date) || (a.id === 'start' ? 1 : 0))
}

export function byYear(items: readonly Milestone[]): MilestoneYear[] {
  const years: MilestoneYear[] = []
  for (const item of items) {
    const year = item.date.slice(0, 4)
    const last = years.at(-1)
    if (last?.year === year) last.milestones.push(item)
    else years.push({ year, milestones: [item] })
  }
  return years
}

export type PendingTrack = { id: string; title: string; detail: string }

export const pendingTracks = (tracks: readonly TrackPath[]): PendingTrack[] =>
  tracks
    .filter((track) => track.required && !track.completed)
    .map(({ id, title, done, total }) => ({ id, title, detail: interpolate(text.lessons, { done, total }) }))
