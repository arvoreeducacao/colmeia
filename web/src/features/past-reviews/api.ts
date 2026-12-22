import { z } from 'zod'
import { fetchJsonOr } from '../../api/fetch-json.js'

export type PastArea = 'all' | 'mine' | 'team'

const nullableText = z.string().nullable()
const nullableNumber = z.number().nullable()

const personSchema = z.object({ id: nullableText, name: z.string(), left: z.boolean() })

const reviewSchema = z.object({
  id: z.number(),
  cycle: z.object({ id: z.number(), name: z.string(), startsOn: nullableText, endsOn: nullableText }),
  person: personSchema,
  own: z.boolean(),
  released: z.boolean(),
})
export type PastReview = z.infer<typeof reviewSchema>

const feedbackSchema = z.object({
  id: z.number(),
  giver: personSchema.nullable(),
  receiver: personSchema,
  kind: z.enum(['positive', 'constructive', 'other']),
  givenOn: z.string(),
  hasText: z.boolean(),
})
export type PastFeedback = z.infer<typeof feedbackSchema>

const surveySchema = z.object({
  id: z.number(),
  name: z.string(),
  startsOn: nullableText,
  endsOn: nullableText,
  answered: z.number(),
})
export type PastSurvey = z.infer<typeof surveySchema>

const overviewSchema = z.object({
  reviews: z.array(reviewSchema),
  feedbacks: z.array(feedbackSchema),
  surveys: z.array(surveySchema).nullable(),
})
export type PastOverview = z.infer<typeof overviewSchema>

const reviewDetailSchema = reviewSchema.extend({
  result: z.object({
    average: nullableNumber,
    zone: nullableText,
    scaleMax: nullableNumber,
    criteria: z.array(
      z.object({
        name: z.string(),
        detail: nullableText,
        average: nullableNumber,
        self: nullableNumber,
        leader: nullableNumber,
        comments: z.array(z.object({ text: z.string(), author: nullableText.optional() })),
      }),
    ),
  }),
})
export type PastReviewDetail = z.infer<typeof reviewDetailSchema>

const feedbackDetailSchema = feedbackSchema.extend({ text: nullableText })
export type PastFeedbackDetail = z.infer<typeof feedbackDetailSchema>

const surveyDetailSchema = surveySchema.extend({
  questions: z.array(
    z.object({
      text: z.string(),
      kind: z.enum(['scale', 'enps', 'choice', 'open']),
      category: nullableText,
      answered: z.number(),
      score: nullableNumber,
      options: z.array(z.object({ label: z.string(), count: z.number() })),
    }),
  ),
})
export type PastSurveyDetail = z.infer<typeof surveyDetailSchema>

const dev = import.meta.env.DEV
const example = <T>(pick: (module: typeof import('./example.js')) => T) =>
  dev ? async () => pick(await import('./example.js')) : undefined

const inArea = (path: string, area: PastArea) => (area === 'all' ? path : `${path}?scope=${area}`)

export const loadOverview =
  (area: PastArea) =>
  (signal: AbortSignal): Promise<PastOverview> =>
    fetchJsonOr(inArea('/api/past-reviews', area), overviewSchema, {
      signal,
      fallback: example((module) => module.exampleOverviews[area]),
    })

export const loadReview =
  (id: string, area: PastArea) =>
  (signal: AbortSignal): Promise<PastReviewDetail> =>
    fetchJsonOr(
      inArea(`/api/past-reviews/reviews/${encodeURIComponent(id)}`, area),
      z.object({ review: reviewDetailSchema }),
      { signal, fallback: example((module) => ({ review: module.exampleReview })) },
    ).then((body) => body.review)

export const loadFeedback =
  (id: string, area: PastArea) =>
  (signal: AbortSignal): Promise<PastFeedbackDetail> =>
    fetchJsonOr(
      inArea(`/api/past-reviews/feedbacks/${encodeURIComponent(id)}`, area),
      z.object({ feedback: feedbackDetailSchema }),
      { signal, fallback: example((module) => ({ feedback: module.exampleFeedback })) },
    ).then((body) => body.feedback)

export const loadSurvey =
  (id: string, area: PastArea) =>
  (signal: AbortSignal): Promise<PastSurveyDetail> =>
    fetchJsonOr(
      inArea(`/api/past-reviews/surveys/${encodeURIComponent(id)}`, area),
      z.object({ survey: surveyDetailSchema }),
      { signal, fallback: example((module) => ({ survey: module.exampleSurvey })) },
    ).then((body) => body.survey)
