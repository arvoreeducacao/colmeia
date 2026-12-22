import { z } from 'zod'
import type { Survey } from '../content.js'

export const maxSurveyText = 2000

export const surveyValuesSchema = z.record(
  z.string().min(1).max(80),
  z.union([z.number().int().min(1).max(5), z.string().trim().max(maxSurveyText)]),
)
export type SurveyValues = z.infer<typeof surveyValuesSchema>

export function readSurveyValues(survey: Survey, given: SurveyValues): SurveyValues | null {
  const values: SurveyValues = {}
  for (const question of survey.questions) {
    const value = given[question.id]
    if (question.kind === 'score') {
      if (typeof value !== 'number') return null
      values[question.id] = value
    } else if (value !== undefined) {
      if (typeof value !== 'string') return null
      if (value !== '') values[question.id] = value
    }
  }
  return values
}

export type SurveyAnswer = {
  personId: string
  trackId: string
  lessonId: string
  values: SurveyValues
  answeredAt: string
}

export type SurveyReport = {
  track: { id: string; title: string }
  lesson: { id: string; title: string }
  questions: Survey['questions']
  answers: { personId: string; name: string; answeredOn: string; values: SurveyValues }[]
  pending: { personId: string; name: string; openedOn: string | null; remindedOn: string | null }[]
}

export type SurveyTheme = { text: string; people: number }
export type SurveyThemes = { answers: number; themes: SurveyTheme[] }
