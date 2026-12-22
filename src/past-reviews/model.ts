import { z } from 'zod'
import { MIN_GROUP_SIZE } from '../core/groups.js'

export const importSource = 'teamguide'

const sourceId = z.number().int().positive().max(2_147_483_647)
const day = z.iso.date()
const text = z.string().trim().min(1)
const optionalText = text.nullable()
const count = z.number().int().nonnegative()

const personRef = z.object({ id: sourceId, name: text, email: optionalText })
export type SourcePerson = z.infer<typeof personRef>

const criterionSchema = z.object({
  name: text,
  detail: optionalText,
  average: z.number().nullable(),
  self: z.number().nullable(),
  leader: z.number().nullable(),
  comments: z.array(z.object({ text, author: personRef.nullable() })),
})

const reviewResultSchema = z.object({
  average: z.number().nullable(),
  zone: optionalText,
  scaleMax: z.number().positive().nullable(),
  criteria: z.array(criterionSchema),
})

const questionSchema = z.object({
  text,
  kind: z.enum(['scale', 'enps', 'choice', 'open']),
  category: optionalText,
  answered: count,
  score: z.number().nullable(),
  options: z.array(z.object({ label: text, count })),
})

export const pastImportSchema = z.object({
  source: z.literal(importSource),
  cycles: z
    .array(z.object({ id: sourceId, name: text, startsOn: day.nullable(), endsOn: day.nullable() }))
    .default([]),
  reviews: z
    .array(
      z.object({
        id: sourceId,
        cycleId: sourceId,
        person: personRef,
        released: z.boolean(),
        result: reviewResultSchema,
      }),
    )
    .default([]),
  feedbacks: z
    .array(
      z.object({
        id: sourceId,
        giver: personRef,
        receiver: personRef,
        kind: z.enum(['positive', 'constructive', 'other']),
        anonymous: z.boolean(),
        hiddenFromReceiver: z.boolean(),
        givenOn: day,
        text: optionalText,
      }),
    )
    .default([]),
  surveys: z
    .array(
      z.object({
        id: sourceId,
        name: text,
        startsOn: day.nullable(),
        endsOn: day.nullable(),
        answered: count,
        questions: z.array(questionSchema),
      }),
    )
    .default([]),
})
export type PastImport = z.infer<typeof pastImportSchema>

export const storedReviewSchema = reviewResultSchema.extend({
  criteria: z.array(
    criterionSchema.extend({
      comments: z.array(z.object({ text, author: z.string().nullable() })),
    }),
  ),
})
export type StoredReview = z.infer<typeof storedReviewSchema>

export const storedSurveySchema = z.object({ questions: z.array(questionSchema) })
export type StoredSurvey = z.infer<typeof storedSurveySchema>
export type SurveyQuestion = z.infer<typeof questionSchema>

export type VisibleReview = Omit<StoredReview, 'criteria'> & {
  criteria: (Omit<StoredReview['criteria'][number], 'comments'> & {
    comments: { text: string; author?: string | null }[]
  })[]
}

export function toStoredReview(result: PastImport['reviews'][number]['result']): StoredReview {
  return {
    ...result,
    criteria: result.criteria.map((criterion) => ({
      ...criterion,
      comments: criterion.comments.map((comment) => ({
        text: comment.text,
        author: comment.author?.name ?? null,
      })),
    })),
  }
}

export function visibleReview(review: StoredReview, showAuthors: boolean): VisibleReview {
  if (showAuthors) return review
  return {
    ...review,
    criteria: review.criteria.map((criterion) => ({
      ...criterion,
      comments: criterion.comments
        .map((comment) => ({ text: comment.text }))
        .sort((a, b) => a.text.localeCompare(b.text, 'pt-BR')),
    })),
  }
}

export function groupedQuestion(question: SurveyQuestion): SurveyQuestion {
  const answered = question.answered >= MIN_GROUP_SIZE ? question.answered : 0
  if (answered && question.kind !== 'open') return question
  return { ...question, answered, score: null, options: [] }
}

export const isEmptyResult = (result: PastImport['reviews'][number]['result']) =>
  result.average === null &&
  result.criteria.every(
    (criterion) =>
      criterion.average === null &&
      criterion.self === null &&
      criterion.leader === null &&
      criterion.comments.length === 0,
  )
