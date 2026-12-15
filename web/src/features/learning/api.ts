import { z } from 'zod'
import { ApiError, fetchJsonOr } from '../../api/fetch-json.js'

export const learningApi = '/api/learning'

const lessonKind = z.enum(['judge', 'point', 'conversation', 'choose', 'challenge'])
export type LessonKind = z.infer<typeof lessonKind>

const trackPath = z.object({
  id: z.string(),
  title: z.string(),
  required: z.boolean(),
  done: z.number(),
  total: z.number(),
  completed: z.boolean(),
  units: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      icon: z.string().nullable(),
      lessons: z.array(
        z.object({
          id: z.string(),
          title: z.string(),
          kind: lessonKind,
          cases: z.number(),
          state: z.enum(['done', 'now', 'locked']),
        }),
      ),
    }),
  ),
})
export type TrackPath = z.infer<typeof trackPath>
export type PathUnit = TrackPath['units'][number]
export type PathLesson = PathUnit['lessons'][number]

const pointer = z.object({ trackId: z.string(), unitId: z.string(), lessonId: z.string() })
export type LessonPointer = z.infer<typeof pointer>

export const mineSchema = z.object({
  streakDays: z.number(),
  waiting: z.number(),
  current: pointer.nullable(),
  tracks: z.array(trackPath),
})
export type MyLearning = z.infer<typeof mineSchema>

export const overviewSchema = z.array(
  z.object({
    id: z.string(),
    title: z.string(),
    required: z.boolean(),
    audience: z.enum(['everyone', 'positions', 'teams', 'leaders']),
    people: z.number(),
    progress: z.number(),
    units: z.array(
      z.object({
        id: z.string(),
        title: z.string(),
        icon: z.string().nullable(),
        progress: z.number(),
        lessons: z.array(
          z.object({ id: z.string(), title: z.string(), kind: lessonKind, cases: z.number() }),
        ),
      }),
    ),
  }),
)
export type TrackOverview = z.infer<typeof overviewSchema>[number]

export const lessonSchema = z.object({
  track: z.object({ id: z.string(), title: z.string() }),
  unit: z.object({ id: z.string(), title: z.string(), number: z.number() }),
  lesson: z.object({
    id: z.string(),
    title: z.string(),
    kind: lessonKind,
    exercises: z.array(
      z.object({
        id: z.string(),
        prompt: z.string(),
        from: z.object({ name: z.string() }).nullable(),
        body: z.string().nullable(),
        options: z.array(z.object({ id: z.string(), text: z.string() })),
      }),
    ),
  }),
})
export type LessonView = z.infer<typeof lessonSchema>
export type Exercise = LessonView['lesson']['exercises'][number]

export const verdictSchema = z.object({
  correct: z.boolean(),
  feedback: z.string().nullable(),
  rightOptionIds: z.array(z.string()),
})
export type Verdict = z.infer<typeof verdictSchema>

export const lessonDoneSchema = z.object({
  track: trackPath,
  trackCompleted: z.boolean(),
  streakDays: z.number(),
  next: pointer.nullable(),
})
export type LessonDone = z.infer<typeof lessonDoneSchema>

const examples = () => import('./example-data.js')
const devOnly = <T>(fallback: () => Promise<T>) => (import.meta.env.DEV ? fallback : undefined)

export const lessonPath = (trackId: string, lessonId: string) =>
  `/tracks/${encodeURIComponent(trackId)}/lessons/${encodeURIComponent(lessonId)}`

export const loadMine = (signal: AbortSignal) =>
  fetchJsonOr(`${learningApi}/me`, mineSchema, {
    signal,
    fallback: devOnly(async () => (await examples()).mineExample),
  })

export const loadOverview = (signal: AbortSignal) =>
  fetchJsonOr(`${learningApi}/tracks`, overviewSchema, {
    signal,
    fallback: devOnly(async () => (await examples()).overviewExample),
  })

export const loadLesson = (trackId: string, lessonId: string) => (signal: AbortSignal) =>
  fetchJsonOr(`${learningApi}${lessonPath(trackId, lessonId)}`, lessonSchema, {
    signal,
    fallback: devOnly(async () => (await examples()).lessonExample),
  })

async function post<Schema extends z.ZodType>(
  path: string,
  schema: Schema,
  payload: unknown,
  fallback: (() => Promise<z.infer<Schema>>) | undefined,
): Promise<z.infer<Schema>> {
  try {
    const response = await fetch(`${learningApi}${path}`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    })
    if (!response.ok) throw new ApiError(response.status, path)
    return schema.parse(await response.json())
  } catch (error) {
    const unreachable = !(error instanceof ApiError) || error.status >= 500
    if (fallback && unreachable) return fallback()
    throw error
  }
}

export const checkAnswer = (trackId: string, lessonId: string, exerciseId: string, optionId: string) =>
  post(
    `${lessonPath(trackId, lessonId)}/check`,
    verdictSchema,
    { exerciseId, optionId },
    devOnly(async () => (await examples()).checkExample(exerciseId, optionId)),
  )

export const completeLesson = (trackId: string, lessonId: string, answers: Record<string, string>) =>
  post(
    `${lessonPath(trackId, lessonId)}/complete`,
    lessonDoneSchema,
    { answers },
    devOnly(async () => (await examples()).doneExample),
  )
