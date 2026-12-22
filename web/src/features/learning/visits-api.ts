import { z } from 'zod'
import { ApiError, fetchJsonOr } from '../../api/fetch-json.js'
import { learningApi, lessonKind, lessonPath } from './api.js'

export const trackWatchSchema = z.object({
  countedSince: z.string(),
  people: z.array(
    z.object({
      personId: z.string(),
      seconds: z.number().nullable(),
      lastAt: z.string().nullable(),
      idleDays: z.number().nullable(),
      stalled: z.boolean(),
      quick: z.boolean(),
      remindedOn: z.string().nullable(),
    }),
  ),
})
export type TrackWatch = z.infer<typeof trackWatchSchema>
export type PersonWatch = TrackWatch['people'][number]

export const personViewsSchema = z.object({
  countedSince: z.string(),
  track: z.object({ id: z.string(), title: z.string() }),
  person: z.object({ id: z.string(), name: z.string() }),
  completed: z.boolean(),
  seconds: z.number(),
  stoppedAt: z.string().nullable(),
  contents: z.array(
    z.object({
      lessonId: z.string(),
      title: z.string(),
      kind: lessonKind,
      minutes: z.number().nullable(),
      day: z.number().nullable(),
      required: z.boolean(),
      opensOn: z.string().nullable(),
      state: z.enum(['done', 'now', 'open', 'locked']),
      opens: z.number(),
      seconds: z.number(),
      lastAt: z.string().nullable(),
    }),
  ),
  remindedOn: z.string().nullable(),
})
export type PersonViews = z.infer<typeof personViewsSchema>
export type ContentWatch = PersonViews['contents'][number]

const remindersSchema = z.object({ sent: z.number(), failed: z.number() })
export type TrackReminders = z.infer<typeof remindersSchema>

const examples = () => import('./visits-example.js')
const devOnly = <T>(fallback: () => Promise<T>) => (import.meta.env.DEV ? fallback : undefined)

const visitsPath = (trackId: string) => `${learningApi}/tracks/${encodeURIComponent(trackId)}/visits`

export const personViewsRoute = (trackId: string, personId: string) =>
  `/tracks/${encodeURIComponent(trackId)}/people/${encodeURIComponent(personId)}`

export const myViewsRoute = (trackId: string) => `/me/tracks/${encodeURIComponent(trackId)}/time`

export const loadTrackWatch = (trackId: string) => (signal: AbortSignal) =>
  fetchJsonOr(visitsPath(trackId), trackWatchSchema, {
    signal,
    fallback: devOnly(async () => (await examples()).trackWatchExample),
  })

export const loadPersonViews = (trackId: string, personId: string | null) => (signal: AbortSignal) =>
  fetchJsonOr(
    personId
      ? `${visitsPath(trackId)}/${encodeURIComponent(personId)}`
      : `${learningApi}/me/tracks/${encodeURIComponent(trackId)}/visits`,
    personViewsSchema,
    { signal, fallback: devOnly(async () => (await examples()).personViewsExample) },
  )

export async function remindTrack(trackId: string, personId?: string): Promise<TrackReminders> {
  const path = `${learningApi}/tracks/${encodeURIComponent(trackId)}/remind`
  const response = await fetch(path, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { accept: 'application/json', 'content-type': 'application/json' },
    body: JSON.stringify(personId ? { personId } : {}),
  })
  if (!response.ok) throw new ApiError(response.status, path)
  return remindersSchema.parse(await response.json())
}

export function sendVisit(
  trackId: string,
  lessonId: string,
  visitId: string,
  seconds: number,
): Promise<void> {
  return fetch(`${learningApi}${lessonPath(trackId, lessonId)}/visits`, {
    method: 'POST',
    credentials: 'same-origin',
    keepalive: true,
    headers: { accept: 'application/json', 'content-type': 'application/json' },
    body: JSON.stringify({ visitId, seconds }),
  }).then(
    () => undefined,
    () => undefined,
  )
}
