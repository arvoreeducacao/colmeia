import { addDays, type TrackPath } from '../model.js'
import type { VisitTotal } from './store.js'

export const stalledAfterDays = 2
export const quickShare = 0.5

export type ContentView = Pick<
  TrackPath['units'][number]['lessons'][number],
  'title' | 'kind' | 'minutes' | 'day' | 'required' | 'opensOn' | 'state'
> & {
  lessonId: string
  opens: number
  seconds: number
  firstAt: string | null
  lastAt: string | null
}

export type PersonWatch = {
  personId: string
  seconds: number | null
  lastAt: string | null
  idleDays: number | null
  stalled: boolean
  quick: boolean
  remindedOn: string | null
}

export const isStalled = (idleDays: number | null) => idleDays !== null && idleDays >= stalledAfterDays

export function contentViews(path: TrackPath, visits: readonly VisitTotal[]): ContentView[] {
  return path.units
    .flatMap((unit) => unit.lessons)
    .map((lesson) => {
      const own = visits.filter((visit) =>
        lesson.linkedTrackId
          ? visit.trackId === lesson.linkedTrackId
          : visit.trackId === path.id && visit.lessonId === lesson.id,
      )
      return {
        lessonId: lesson.id,
        title: lesson.title,
        kind: lesson.kind,
        minutes: lesson.minutes,
        day: lesson.day,
        required: lesson.required,
        opensOn: lesson.opensOn,
        state: lesson.state,
        opens: own.reduce((sum, visit) => sum + visit.opens, 0),
        seconds: own.reduce((sum, visit) => sum + visit.seconds, 0),
        firstAt: own.map((visit) => visit.firstAt).sort()[0] ?? null,
        lastAt: latest(own.map((visit) => visit.lastAt)),
      }
    })
}

export function latest(moments: readonly (string | null | undefined)[]): string | null {
  return moments.reduce<string | null>((last, at) => (at && (!last || at > last) ? at : last), null)
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000)
}

const isWeekend = (date: string) => [0, 6].includes(new Date(`${date}T12:00:00Z`).getUTCDay())

export function workdaysWithout(lastDay: string, today: string): number {
  let count = 0
  for (let day = addDays(lastDay, 1); day < today; day = addDays(day, 1)) if (!isWeekend(day)) count += 1
  return count
}

export function wasQuick(views: readonly ContentView[], completedAt: ReadonlyMap<string, string>): boolean {
  const videos = views.filter((view) => view.required && view.kind === 'video' && view.minutes !== null)
  const measured = (view: ContentView) => {
    const done = completedAt.get(view.lessonId)
    return done !== undefined && view.firstAt !== null && view.firstAt <= done
  }
  if (videos.length === 0 || !videos.every(measured)) return false
  const length = (view: ContentView) => (view.minutes ?? 0) * 60
  const watched = videos.reduce((sum, view) => sum + Math.min(view.seconds, length(view)), 0)
  return watched < quickShare * videos.reduce((sum, view) => sum + length(view), 0)
}

export function stoppedAt(views: readonly ContentView[]): ContentView | null {
  return views
    .filter((view) => view.state !== 'done' && view.lastAt !== null)
    .reduce<ContentView | null>(
      (last, view) => (last && (last.lastAt ?? '') >= (view.lastAt ?? '') ? last : view),
      null,
    )
}
