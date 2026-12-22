import { z } from 'zod'
import { fetchJsonOr } from '../../api/fetch-json.js'
import { learningApi, lessonKind, lessonSchema, surveyQuestionSchema, trackPath } from './api.js'
import { audienceSchema, type TrackAudience } from './emails-api.js'

const buildItem = z.object({
  id: z.string(),
  kind: lessonKind,
  title: z.string(),
  detail: z.string().nullable(),
  url: z.string().nullable(),
  file: z.string().nullable().default(null),
  minutes: z.number().nullable(),
  day: z.number().nullable(),
  required: z.boolean(),
  linkedTrackId: z.string().nullable(),
  questions: z.array(surveyQuestionSchema).default([]),
})
export type BuildItem = z.infer<typeof buildItem>

export const trackBuildSchema = z.object({
  id: z.string(),
  title: z.string(),
  type: z.string(),
  required: z.boolean(),
  dueOn: z.string().nullable().default(null),
  audience: audienceSchema,
  draft: z.boolean(),
  uploads: z.boolean().default(false),
  people: z.number(),
  items: z.array(buildItem),
  linkable: z.array(z.object({ id: z.string(), title: z.string() })),
})
export type TrackBuild = z.infer<typeof trackBuildSchema>

export type TrackDetails = {
  title: string
  type: string
  required: boolean
  dueOn: string | null
  audience: TrackAudience
}

type ItemBase = { required: boolean; day?: number }
export type ItemInput =
  | (ItemBase & {
      kind: 'video'
      title: string
      detail?: string
      url?: string
      file?: string
      minutes: number
    })
  | (ItemBase & { kind: 'material'; title: string; detail?: string; url: string })
  | (ItemBase & { kind: 'track'; trackId: string })
  | (ItemBase & {
      kind: 'survey'
      title: string
      detail?: string
      questions: { id?: string; text: string; kind: 'score' | 'text' }[]
    })
export type ItemKind = ItemInput['kind']

export const onboardingType = 'onboarding'
export const lastDay = 120
export const maxSurveyQuestions = 15

export class BuildError extends Error {
  constructor(readonly code: string) {
    super(code)
  }
}

async function send<Schema extends z.ZodType>(
  method: 'POST' | 'PUT' | 'DELETE',
  path: string,
  schema: Schema,
  payload?: unknown,
): Promise<z.infer<Schema>> {
  const response = await fetch(`${learningApi}${path}`, {
    method,
    credentials: 'same-origin',
    headers: { accept: 'application/json', 'content-type': 'application/json' },
    ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
  })
  const body = (await response.json().catch(() => null)) as { error?: string } | null
  if (!response.ok) throw new BuildError(body?.error ?? 'failed')
  return schema.parse(body)
}

const examples = () => import('./build-example.js')
const devOnly = <T>(fallback: () => Promise<T>) => (import.meta.env.DEV ? fallback : undefined)

const base = (trackId: string) => `/tracks/${encodeURIComponent(trackId)}`
const itemPath = (trackId: string, itemId: string) =>
  `${base(trackId)}/build/items/${encodeURIComponent(itemId)}`

export const loadBuild = (trackId: string) => (signal: AbortSignal) =>
  fetchJsonOr(`${learningApi}${base(trackId)}/build`, trackBuildSchema, {
    signal,
    fallback: devOnly(async () => (await examples()).buildExample),
  })

export const loadPreview = (trackId: string) => (signal: AbortSignal) =>
  fetchJsonOr(`${learningApi}${base(trackId)}/preview`, trackPath, {
    signal,
    fallback: devOnly(async () => (await examples()).previewExample),
  })

export const loadPreviewLesson = (trackId: string, lessonId: string) => (signal: AbortSignal) =>
  fetchJsonOr(
    `${learningApi}${base(trackId)}/preview/lessons/${encodeURIComponent(lessonId)}`,
    lessonSchema,
    {
      signal,
      fallback: devOnly(async () => (await examples()).previewLessonExample(lessonId)),
    },
  )

export const createDraft = (input: TrackDetails) =>
  send('POST', '/tracks/drafts', z.object({ id: z.string() }), input)

export const discardDraft = (trackId: string) =>
  send('DELETE', `/tracks/drafts/${encodeURIComponent(trackId)}`, z.object({ ok: z.boolean() }))

export const saveDetails = (trackId: string, input: TrackDetails) =>
  send('PUT', `${base(trackId)}/build`, trackBuildSchema, input)

export const publishTrack = (trackId: string) =>
  send('POST', `${base(trackId)}/build/publish`, trackBuildSchema)

export const saveItem = (trackId: string, itemId: string | null, input: ItemInput) =>
  itemId
    ? send('PUT', itemPath(trackId, itemId), trackBuildSchema, input)
    : send('POST', `${base(trackId)}/build/items`, trackBuildSchema, input)

export const moveItem = (trackId: string, itemId: string, by: -1 | 1) =>
  send('POST', `${itemPath(trackId, itemId)}/move`, trackBuildSchema, { by })

export const removeItem = (trackId: string, itemId: string) =>
  send('DELETE', itemPath(trackId, itemId), trackBuildSchema)
