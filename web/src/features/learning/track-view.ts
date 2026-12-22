import { formatCalendarDate, interpolate, plural } from '../../i18n/format.js'
import type { MyLearning, PathLesson, PathUnit, TrackOverview, TrackPath, TrackType } from './api.js'
import { messages } from './messages.js'

export const securityTrackId = 'security'

export const dueText = (dueOn: string) =>
  interpolate(messages.due, { date: formatCalendarDate(dueOn, 'long') })

export const withDue = (text: string, dueOn: string | null) => (dueOn ? `${text} · ${dueText(dueOn)}` : text)

export function audienceLabel(track: Pick<TrackOverview, 'audience' | 'people' | 'required'>): string {
  const forms =
    track.audience === 'leaders' ? messages.overview.audience.leaders : messages.overview.audience.people
  const count = plural(track.people, forms)
  return track.required ? `${count} · ${messages.overview.required}` : count
}

export function audienceName(track: Pick<TrackOverview, 'audience' | 'people'>): string {
  return (
    messages.overview.audienceNames[track.audience] ?? plural(track.people, messages.overview.audience.people)
  )
}

export function groupByType<T extends { type: string }>(
  tracks: readonly T[],
  types: readonly TrackType[],
): { type: TrackType; tracks: T[] }[] {
  return types
    .map((type) => ({ type, tracks: tracks.filter((track) => track.type === type.id) }))
    .filter((group) => group.tracks.length > 0)
}

const zigzag = [0, 60, 90, 60, 0, -60, -90, -60]

export function nodeOffset(index: number): number {
  return zigzag[index % zigzag.length]
}

export function pickTrack(mine: MyLearning, requestedId: string | null): TrackPath | undefined {
  return (
    mine.tracks.find((track) => track.id === requestedId) ??
    mine.tracks.find((track) => track.id === mine.current?.trackId) ??
    mine.tracks.find((track) => !track.completed) ??
    mine.tracks[0]
  )
}

export function focusUnit(track: TrackPath): { unit: PathUnit; number: number } | undefined {
  const index = track.units.findIndex((unit) => unit.lessons.some((lesson) => lesson.state === 'now'))
  const at = index >= 0 ? index : track.units.length - 1
  const unit = track.units[at]
  return unit ? { unit, number: at + 1 } : undefined
}

export type PathStep =
  | { kind: 'unit'; unit: PathUnit; number: number; opened: boolean }
  | { kind: 'lesson'; lesson: PathLesson; offset: number }
  | { kind: 'trophy'; offset: number; reached: boolean }

export function pathSteps(track: TrackPath): PathStep[] {
  const steps: PathStep[] = []
  const focus = focusUnit(track)
  let position = 0
  track.units.forEach((unit, index) => {
    if (index > 0 || (focus && focus.number > 1)) {
      const opened = unit.lessons.some((lesson) => lesson.state !== 'locked') && focus?.unit.id !== unit.id
      steps.push({ kind: 'unit', unit, number: index + 1, opened })
    }
    for (const lesson of unit.lessons) {
      steps.push({ kind: 'lesson', lesson, offset: nodeOffset(position) })
      position += 1
    }
  })
  steps.push({ kind: 'trophy', offset: nodeOffset(position), reached: track.completed })
  return steps
}

export function unitTips(unit: PathUnit): { id: string; title: string; tip: string }[] {
  return unit.lessons.flatMap(({ id, title, tip, kind }) =>
    tip && kind !== 'trophy' && kind !== 'challenge' ? [{ id, title, tip }] : [],
  )
}

export function progressPercent(track: Pick<TrackPath, 'done' | 'total'>): number {
  return track.total === 0 ? 0 : Math.round((100 * track.done) / track.total)
}
