import { interpolate } from '../../i18n/format.js'
import {
  type WritingAssessment,
  type WritingAssessmentInput,
  writingAssessmentLimits,
} from './api/schemas.js'
import { formatNumber } from './format.js'
import { messages } from './messages.js'
import { splitLines } from './scenarios.js'

const errors = messages.writingLibrary.form.errors

export type WritingField = 'title' | 'case' | 'rubric' | 'timeLimitMinutes' | 'maxChars'
export type WritingForm = Record<WritingField, string>
export type WritingErrors = Partial<Record<WritingField, string>>

export const emptyWritingForm: WritingForm = {
  title: '',
  case: '',
  rubric: '',
  timeLimitMinutes: '20',
  maxChars: '1500',
}

export const writingFormOf = (entry: WritingAssessment): WritingForm => ({
  title: entry.title,
  case: entry.case,
  rubric: entry.rubric.join('\n'),
  timeLimitMinutes: String(entry.timeLimitMinutes),
  maxChars: String(entry.maxChars),
})

const wholeIn = (value: string, range: { min: number; max: number }) => {
  const trimmed = value.trim()
  const number = Number(trimmed)
  return /^\d+$/.test(trimmed) && number >= range.min && number <= range.max ? number : null
}

export function validateWriting(
  form: WritingForm,
): { input: WritingAssessmentInput; errors?: undefined } | { input?: undefined; errors: WritingErrors } {
  const found: WritingErrors = {}
  for (const field of ['title', 'case'] as const) {
    const value = form[field].trim()
    const max = writingAssessmentLimits[field]
    if (!value) found[field] = errors.required
    else if (value.length > max) found[field] = interpolate(errors.tooLong, { max })
  }
  const rubric = splitLines(form.rubric)
  if (rubric.length === 0) found.rubric = errors.required
  else if (rubric.length > writingAssessmentLimits.criteria)
    found.rubric = interpolate(errors.tooManyLines, { max: writingAssessmentLimits.criteria })
  else if (rubric.some((line) => line.length > writingAssessmentLimits.criterion))
    found.rubric = interpolate(errors.lineTooLong, { max: writingAssessmentLimits.criterion })
  const minutes = wholeIn(form.timeLimitMinutes, writingAssessmentLimits.minutes)
  if (minutes === null) found.timeLimitMinutes = interpolate(errors.range, writingAssessmentLimits.minutes)
  const chars = wholeIn(form.maxChars, writingAssessmentLimits.chars)
  if (chars === null)
    found.maxChars = interpolate(errors.range, {
      min: formatNumber(writingAssessmentLimits.chars.min),
      max: formatNumber(writingAssessmentLimits.chars.max),
    })
  if (Object.keys(found).length > 0 || minutes === null || chars === null) return { errors: found }
  return {
    input: {
      title: form.title.trim(),
      case: form.case.trim(),
      rubric,
      timeLimitMinutes: minutes,
      maxChars: chars,
    },
  }
}
