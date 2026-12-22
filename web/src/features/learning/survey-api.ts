import { z } from 'zod'
import { ApiError, fetchJsonOr } from '../../api/fetch-json.js'
import { learningApi, surveyQuestionSchema } from './api.js'

export const surveyReportSchema = z.object({
  track: z.object({ id: z.string(), title: z.string() }),
  lesson: z.object({ id: z.string(), title: z.string() }),
  questions: z.array(surveyQuestionSchema),
  answers: z.array(
    z.object({
      personId: z.string(),
      name: z.string(),
      answeredOn: z.string(),
      values: z.record(z.string(), z.union([z.number(), z.string()])),
    }),
  ),
  pending: z.array(
    z.object({
      personId: z.string(),
      name: z.string(),
      openedOn: z.string().nullable(),
      remindedOn: z.string().nullable(),
    }),
  ),
})
export type SurveyReport = z.infer<typeof surveyReportSchema>

export const surveyThemesSchema = z.object({
  answers: z.number(),
  themes: z.array(z.object({ text: z.string(), people: z.number() })),
})
export type SurveyThemes = z.infer<typeof surveyThemesSchema>

const remindersSchema = z.object({ sent: z.number(), failed: z.number() })
export type SurveyReminders = z.infer<typeof remindersSchema>

const examples = () => import('./survey-example.js')
const devOnly = <T>(fallback: () => Promise<T>) => (import.meta.env.DEV ? fallback : undefined)

const surveyPath = (trackId: string, lessonId: string) =>
  `${learningApi}/tracks/${encodeURIComponent(trackId)}/surveys/${encodeURIComponent(lessonId)}`

export const surveyRoute = (trackId: string, lessonId: string) =>
  `/tracks/${encodeURIComponent(trackId)}/surveys/${encodeURIComponent(lessonId)}`

export const loadSurvey = (trackId: string, lessonId: string) => (signal: AbortSignal) =>
  fetchJsonOr(surveyPath(trackId, lessonId), surveyReportSchema, {
    signal,
    fallback: devOnly(async () => (await examples()).surveyReportExample),
  })

export const loadThemes = (trackId: string, lessonId: string) => (signal: AbortSignal) =>
  fetchJsonOr(`${surveyPath(trackId, lessonId)}/themes`, surveyThemesSchema, {
    signal,
    fallback: devOnly(async () => (await examples()).surveyThemesExample),
  })

export async function remindPending(trackId: string, lessonId: string): Promise<SurveyReminders> {
  const path = `${surveyPath(trackId, lessonId)}/remind`
  const response = await fetch(path, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { accept: 'application/json' },
  })
  if (!response.ok) throw new ApiError(response.status, path)
  return remindersSchema.parse(await response.json())
}
