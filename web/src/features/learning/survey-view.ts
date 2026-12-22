import { formatCalendarDate, interpolate, plural } from '../../i18n/format.js'
import type { SurveyReport } from './survey-api.js'
import { surveyMessages } from './survey-messages.js'
import { csvCell } from './training-csv.js'

const t = surveyMessages.report

export type ScoreLine = { id: string; text: string; count: number; high: number; mean: number | null }
export type TextAnswer = { personId: string; name: string; answeredOn: string; text: string }
export type TextLine = { id: string; text: string; answers: TextAnswer[] }

const meanOf = (values: readonly number[]) =>
  values.length === 0 ? null : values.reduce((sum, value) => sum + value, 0) / values.length

const scoresOf = (report: SurveyReport, questionId: string) =>
  report.answers.flatMap(({ values }) => {
    const value = values[questionId]
    return typeof value === 'number' ? [value] : []
  })

export const scoreLines = (report: SurveyReport): ScoreLine[] =>
  report.questions
    .filter((question) => question.kind === 'score')
    .map(({ id, text }) => {
      const scores = scoresOf(report, id)
      return {
        id,
        text,
        count: scores.length,
        high: scores.filter((score) => score >= 4).length,
        mean: meanOf(scores),
      }
    })

export const textLines = (report: SurveyReport): TextLine[] =>
  report.questions
    .filter((question) => question.kind === 'text')
    .map(({ id, text }) => ({
      id,
      text,
      answers: report.answers.flatMap(({ personId, name, answeredOn, values }) => {
        const value = values[id]
        return typeof value === 'string' ? [{ personId, name, answeredOn, text: value }] : []
      }),
    }))

export const overallMean = (report: SurveyReport) =>
  meanOf(
    report.questions
      .filter((question) => question.kind === 'score')
      .flatMap((question) => scoresOf(report, question.id)),
  )

export const decimal = (value: number) =>
  value.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })

export function surveySummary(report: SurveyReport): string {
  const done = report.answers.length
  const total = done + report.pending.length
  if (total === 0) return t.nobody
  const mean = overallMean(report)
  const count = total === 1 ? interpolate(t.summaryOne, { done }) : interpolate(t.summary, { done, total })
  return count + (mean === null ? '' : interpolate(t.mean, { mean: decimal(mean) }))
}

const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000)

export function pendingText(person: SurveyReport['pending'][number], today: string): string {
  if (person.remindedOn === today) return t.remindedToday
  if (person.remindedOn) return interpolate(t.reminded, { date: formatCalendarDate(person.remindedOn) })
  if (!person.openedOn) return t.openNow
  return plural(Math.max(0, daysBetween(person.openedOn, today)), t.received)
}

export function surveyCsv(report: SurveyReport): string {
  const header = [
    t.csvColumns.name,
    t.csvColumns.answeredOn,
    ...report.questions.map((question) => question.text),
  ]
  const lines = report.answers.map((answer) => [
    answer.name,
    answer.answeredOn,
    ...report.questions.map((question) => String(answer.values[question.id] ?? '')),
  ])
  return `\uFEFF${[header, ...lines].map((line) => line.map(csvCell).join(',')).join('\r\n')}\r\n`
}
