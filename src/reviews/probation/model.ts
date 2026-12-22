import { z } from 'zod'
import { addDays } from '../../flows/model.js'
import type { CheckpointRow } from './store.js'

export const DEFAULT_CHECKPOINTS = [45, 90] as const
export const ASK_DAYS_BEFORE = 10
export const READ_DAYS_BEFORE = 5
export const MAX_READ_ATTEMPTS = 3
export const MAX_ANSWER_LENGTH = 8000

const calendarDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

export const startInputSchema = z.object({
  personId: z.uuid(),
  startDate: calendarDate.optional(),
})

export const decisionInputSchema = z.object({
  decision: z.enum(['continue', 'end']),
  note: z.string().trim().max(2000).optional(),
})

export const maxExtraQuestions = 10

const extraQuestions = z.array(z.string().trim().min(3).max(200)).max(maxExtraQuestions)

export type ExtraQuestions = { person: string[]; leader: string[] }

export const questionPartSchema = z.object({
  respondent: z.enum(['person', 'leader']),
  questions: extraQuestions,
})
export type QuestionPart = z.infer<typeof questionPartSchema>

export type QuestionPartState = {
  questions: string[]
  approvedAt: string | null
  draft: { questions: string[]; suggested: boolean } | null
}
export type QuestionsState = Record<QuestionPart['respondent'], QuestionPartState>

export const suggestedQuestions: ExtraQuestions = {
  person: [
    'O trabalho do dia a dia é o que você esperava quando entrou? O que está diferente?',
    'Você sabe o que se espera de você e como o seu trabalho é avaliado?',
    'Como está a sua relação com o time?',
    'O que você quer aprender ou assumir nos próximos três meses?',
  ],
  leader: [
    'O que a pessoa já faz sem ajuda e em que ainda precisa de apoio?',
    'O que vocês combinaram na chegada aconteceu? O que ficou para trás?',
    'Como a pessoa recebe feedback e trabalha com o time?',
    'Você recomenda que a pessoa continue depois dos 90 dias? Por quê?',
  ],
}

export const lastCheckpointDay = Math.max(...DEFAULT_CHECKPOINTS)

export const cancelInputSchema = z.object({ reason: z.string().trim().min(1).max(500) })

export const signals = ['ok', 'watch', 'risk'] as const

export const readingSchema = z.object({
  rows: z
    .array(
      z.object({
        topic: z.string().min(1).max(80),
        atHiring: z.string().max(300).nullable(),
        today: z.string().min(1).max(300),
        signal: z.enum(signals),
      }),
    )
    .min(1)
    .max(6),
  risk: z.boolean(),
  riskReason: z.string().max(300).nullable(),
  suggestion: z.string().max(200).nullable(),
  summary: z.string().min(1).max(800),
})
export type Reading = z.infer<typeof readingSchema>

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)
}

export const dueOn = (startDate: string, day: number) => addDays(startDate, day - 1)

export const dayOf = (startDate: string, today: string) => daysBetween(startDate, today) + 1

export function schedule(
  startDate: string,
  days: readonly number[],
  today: string,
): Pick<CheckpointRow, 'day' | 'askOn' | 'readOn' | 'dueOn' | 'status'>[] {
  return days.map((day) => {
    const due = dueOn(startDate, day)
    const earliest = (date: string) => (date < startDate ? startDate : date)
    return {
      day,
      askOn: earliest(addDays(due, -ASK_DAYS_BEFORE)),
      readOn: earliest(addDays(due, -READ_DAYS_BEFORE)),
      dueOn: due,
      status: due < today ? ('missed' as const) : ('scheduled' as const),
    }
  })
}

export const shortDate = (date: string) => `${Number(date.slice(8, 10))}/${Number(date.slice(5, 7))}`
