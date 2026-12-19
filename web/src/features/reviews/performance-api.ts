import { z } from 'zod'
import {
  axes,
  type CycleInput,
  evidenceKinds,
  levelSchema,
  type ReviewContent,
  reviewModelSchema,
} from '../../../../src/reviews/performance/model.js'
import { ApiError, fetchJson, fetchJsonOr } from '../../api/fetch-json.js'
import { announceChange } from '../../api/use-resource.js'
import { type ViewScope, withScope } from '../../app/team-scope.js'
import type { Session } from '../../session/session.js'

const calendarDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const briefSchema = z.object({ id: z.string(), name: z.string(), preferredName: z.string().nullable() })
const personSchema = briefSchema.extend({
  positionTitle: z.string().nullable(),
  teamName: z.string().nullable(),
  startDate: calendarDate.nullable(),
})
const cellSchema = z.object({ performance: levelSchema, culture: levelSchema })
export type Cell = z.infer<typeof cellSchema>

export const cycleStatuses = ['draft', 'open', 'closed'] as const
export const reviewStatuses = ['excluded', 'drafting', 'to_sign', 'signed', 'closed'] as const
export const excludedReasons = ['too_new', 'probation', 'no_leader'] as const
export const selfStatuses = ['drafting', 'to_sign', 'signed'] as const

export const cycleSchema = z.object({
  id: z.string(),
  name: z.string(),
  periodStart: calendarDate,
  periodEnd: calendarDate,
  signBy: calendarDate,
  calibrationOn: calendarDate,
  conversationsBy: calendarDate,
  minTenureDays: z.number().int(),
  selfReview: z.boolean().default(false),
  model: reviewModelSchema,
  status: z.enum(cycleStatuses),
  openedAt: z.string().nullable(),
  closedAt: z.string().nullable(),
})
export type Cycle = z.infer<typeof cycleSchema>

export const reviewRowSchema = z.object({
  id: z.string(),
  person: personSchema.nullable(),
  reviewer: briefSchema.nullable(),
  status: z.enum(reviewStatuses),
  excludedReason: z.enum(excludedReasons).nullable(),
  placement: cellSchema.nullable(),
  proposed: cellSchema.nullable(),
  calibrated: cellSchema.nullable(),
  signedAt: z.string().nullable(),
  closedAt: z.string().nullable(),
  selfStatus: z.enum(selfStatuses).nullable().default(null),
})
export type ReviewRow = z.infer<typeof reviewRowSchema>

export const cycleDetailSchema = cycleSchema.extend({
  counts: z.object({
    inCycle: z.number().int(),
    drafting: z.number().int(),
    toSign: z.number().int(),
    signed: z.number().int(),
    closed: z.number().int(),
    excluded: z.number().int(),
    selfToSign: z.number().int().default(0),
    selfSigned: z.number().int().default(0),
  }),
  late: z.array(z.object({ reviewer: briefSchema, toSign: z.number().int() })).default([]),
  reviews: z.array(reviewRowSchema),
})
export type CycleDetail = z.infer<typeof cycleDetailSchema>

export const evidenceSchema = z.object({
  kind: z.enum(evidenceKinds),
  at: z.string().nullable(),
  label: z.string(),
  conversationId: z.string().nullable(),
  quote: z.string().nullable(),
})
export type Evidence = z.infer<typeof evidenceSchema>

const draftSchema = z.object({
  criteria: z.array(
    z.object({
      key: z.string(),
      level: levelSchema.nullable(),
      text: z.string(),
      evidence: z.array(evidenceSchema),
    }),
  ),
  strongest: z.string(),
  toDevelop: z.string(),
})
export type Draft = z.infer<typeof draftSchema>

const contentSchema = z.object({
  criteria: z.array(z.object({ key: z.string(), level: levelSchema.nullable(), text: z.string() })),
  strongest: z.string(),
  toDevelop: z.string(),
})

export const selfReviewSchema = z.object({
  id: z.string(),
  cycle: cycleSchema,
  status: z.enum(selfStatuses),
  suggestion: draftSchema.nullable(),
  content: contentSchema.nullable(),
  draftedAt: z.string().nullable(),
  signedAt: z.string().nullable(),
  canEdit: z.boolean(),
})
export type SelfReview = z.infer<typeof selfReviewSchema>

export const reviewSchema = z.object({
  id: z.string(),
  cycle: cycleSchema,
  person: personSchema.nullable(),
  reviewer: briefSchema.nullable(),
  status: z.enum(reviewStatuses),
  excludedReason: z.enum(excludedReasons).nullable(),
  suggestion: draftSchema.nullable(),
  content: contentSchema.nullable(),
  placement: z.object({ proposed: cellSchema.nullable(), calibrated: cellSchema.nullable() }),
  draftedAt: z.string().nullable(),
  signedBy: briefSchema.nullable(),
  signedAt: z.string().nullable(),
  calibratedBy: briefSchema.nullable(),
  calibratedAt: z.string().nullable(),
  closedAt: z.string().nullable(),
  selfStatus: z.enum(selfStatuses).nullable().default(null),
  selfReview: z.object({ content: contentSchema, signedAt: z.string().nullable() }).nullable().default(null),
  canEdit: z.boolean(),
  canSign: z.boolean(),
  canCalibrate: z.boolean(),
  canClose: z.boolean(),
})
export type Review = z.infer<typeof reviewSchema>

export const mineSchema = z.array(
  z.object({
    id: z.string(),
    cycle: z.object({ id: z.string(), name: z.string(), periodStart: calendarDate, periodEnd: calendarDate }),
    criteria: z.array(
      z.object({
        key: z.string(),
        name: z.string(),
        axis: z.enum(axes),
        level: levelSchema.nullable(),
        text: z.string(),
        evidence: z.array(evidenceSchema),
      }),
    ),
    strongest: z.string(),
    toDevelop: z.string(),
    closedAt: z.string().nullable(),
  }),
)
export type MyReview = z.infer<typeof mineSchema>[number]

export const proposalSchema = z.object({
  year: z.number().int(),
  periodStart: calendarDate,
  periodEnd: calendarDate,
  opensOn: calendarDate,
  signBy: calendarDate,
  calibrationOn: calendarDate,
  conversationsBy: calendarDate,
  minTenureDays: z.number().int(),
  selfReview: z.boolean().default(true),
  model: reviewModelSchema,
  basedOn: z.object({ id: z.string(), name: z.string() }).nullable(),
  preview: z.object({
    inCycle: z.number().int(),
    reviewers: z.number().int(),
    excluded: z.object({
      too_new: z.number().int(),
      probation: z.number().int(),
      no_leader: z.number().int(),
    }),
  }),
})
export type Proposal = z.infer<typeof proposalSchema>

export const calibrationSuggestionSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('leader_skew'),
    reviewerId: z.string(),
    reviewIds: z.array(z.string()),
    cell: cellSchema.nullable(),
    share: z.number(),
  }),
  z.object({
    kind: z.literal('off_evidence'),
    reviewIds: z.array(z.string()),
    proposed: cellSchema,
    suggested: cellSchema,
  }),
  z.object({
    kind: z.literal('no_evidence'),
    reviewIds: z.array(z.string()),
    proposed: cellSchema,
    suggested: cellSchema,
  }),
  z.object({
    kind: z.literal('self_gap'),
    reviewIds: z.array(z.string()),
    proposed: cellSchema,
    self: cellSchema,
  }),
])
export type CalibrationSuggestion = z.infer<typeof calibrationSuggestionSchema>

export const performancePath = '/api/reviews/performance'
export const cyclePath = (id: string) => `${performancePath}/cycles/${encodeURIComponent(id)}`
const reviewPath = (id: string) => `${performancePath}/${encodeURIComponent(id)}`

const dev = import.meta.env.DEV
const examples = () => import('./performance-example.js')

export const followsAllCycles = (session: Session) => session.roles.includes('people_team')

export const teamCyclesPath = '/me/team/reviews'
export const cyclesBase = (scope: ViewScope) => (scope === 'team' ? teamCyclesPath : '/reviews/cycles')

export const loadCycles = (signal: AbortSignal, scope: ViewScope = 'all') =>
  fetchJsonOr(withScope(`${performancePath}/cycles`, scope), z.array(cycleSchema), {
    signal,
    fallback: dev ? async () => (await examples()).exampleCycles() : undefined,
  })

export const loadStarterModel = (signal: AbortSignal) =>
  fetchJsonOr(`${performancePath}/cycles/model`, reviewModelSchema, {
    signal,
    fallback: dev ? async () => (await examples()).exampleModel() : undefined,
  })

export const loadProposal = (signal: AbortSignal) =>
  fetchJsonOr(`${performancePath}/cycles/proposal`, z.object({ proposal: proposalSchema.nullable() }), {
    signal,
    fallback: dev ? async () => ({ proposal: (await examples()).exampleProposal() }) : undefined,
  })

export const loadCalibration = (id: string) => (signal: AbortSignal) =>
  fetchJsonOr(`${cyclePath(id)}/calibration`, z.array(calibrationSuggestionSchema), {
    signal,
    fallback: dev ? async () => (await examples()).exampleCalibration(id) : undefined,
  })

export const loadCycle =
  (id: string, session: Session, scope: ViewScope = 'all') =>
  (signal: AbortSignal) =>
    fetchJsonOr(withScope(cyclePath(id), scope), cycleDetailSchema, {
      signal,
      fallback: dev ? async () => (await examples()).exampleCycle(id, session) : undefined,
    })

export type ReviewToSign = { cycleId: string; row: ReviewRow }

async function fetchReviewsToSign(signal: AbortSignal): Promise<ReviewToSign[]> {
  const cycles = await fetchJson(withScope(`${performancePath}/cycles`, 'team'), z.array(cycleSchema), {
    signal,
  })
  const details = await Promise.all(
    cycles
      .filter((cycle) => cycle.status === 'open')
      .map((cycle) => fetchJson(withScope(cyclePath(cycle.id), 'team'), cycleDetailSchema, { signal })),
  )
  return details.flatMap((detail) =>
    detail.reviews.filter((row) => row.status === 'to_sign').map((row) => ({ cycleId: detail.id, row })),
  )
}

export async function loadReviewsToSign(signal: AbortSignal): Promise<ReviewToSign[]> {
  try {
    return await fetchReviewsToSign(signal)
  } catch (error) {
    const refused = error instanceof ApiError && (error.status === 401 || error.status === 403)
    if (!dev || refused || signal.aborted) throw error
    return (await examples()).exampleReviewsToSign()
  }
}

export const loadReview = (id: string, session: Session) => (signal: AbortSignal) =>
  fetchJsonOr(reviewPath(id), reviewSchema, {
    signal,
    fallback: dev ? async () => (await examples()).exampleReview(id, session) : undefined,
  })

export const loadMine = (signal: AbortSignal) =>
  fetchJsonOr(`${performancePath}/mine`, mineSchema, {
    signal,
    fallback: dev ? async () => (await examples()).exampleMine() : undefined,
  })

export const loadSelfReviews = (signal: AbortSignal) =>
  fetchJsonOr(`${performancePath}/self`, z.array(selfReviewSchema), {
    signal,
    fallback: dev ? async () => (await examples()).exampleSelfReviews() : undefined,
  })

export class PerformanceRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | null,
  ) {
    super(`performance request failed with ${status}`)
  }
}

async function send<Schema extends z.ZodType>(
  method: 'POST' | 'PUT' | 'DELETE',
  path: string,
  schema: Schema,
  payload: unknown,
  fetcher: typeof fetch,
): Promise<z.infer<Schema>> {
  const response = await fetcher(path, {
    method,
    credentials: 'same-origin',
    headers: { accept: 'application/json', 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  })
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: unknown } | null
    throw new PerformanceRequestError(response.status, typeof body?.error === 'string' ? body.error : null)
  }
  return schema.parse(await response.json())
}

export const createCycle = (input: CycleInput, fetcher: typeof fetch = fetch) =>
  send('POST', `${performancePath}/cycles`, cycleSchema, input, fetcher)

export const updateCycle = (id: string, input: CycleInput, fetcher: typeof fetch = fetch) =>
  send('PUT', cyclePath(id), cycleSchema, input, fetcher)

export const openCycle = (id: string, fetcher: typeof fetch = fetch) =>
  send('POST', `${cyclePath(id)}/open`, cycleDetailSchema, {}, fetcher)

export const closeCycle = (id: string, fetcher: typeof fetch = fetch) =>
  send('POST', `${cyclePath(id)}/close`, cycleDetailSchema, {}, fetcher)

export const saveReview = (id: string, content: ReviewContent, fetcher: typeof fetch = fetch) =>
  send('PUT', reviewPath(id), reviewSchema, content, fetcher)

export const signReview = async (id: string, fetcher: typeof fetch = fetch) => {
  const review = await send('POST', `${reviewPath(id)}/sign`, reviewSchema, {}, fetcher)
  announceChange()
  return review
}

export const calibrateReview = (id: string, cell: Cell, fetcher: typeof fetch = fetch) =>
  send('PUT', `${reviewPath(id)}/placement`, reviewSchema, cell, fetcher)

export const uncalibrateReview = (id: string, fetcher: typeof fetch = fetch) =>
  send('DELETE', `${reviewPath(id)}/placement`, reviewSchema, {}, fetcher)

export const closeReview = (id: string, fetcher: typeof fetch = fetch) =>
  send('POST', `${reviewPath(id)}/close`, reviewSchema, {}, fetcher)

const selfPath = (id: string) => `${performancePath}/self/${encodeURIComponent(id)}`

export const saveSelfReview = (id: string, content: ReviewContent, fetcher: typeof fetch = fetch) =>
  send('PUT', selfPath(id), selfReviewSchema, content, fetcher)

export const signSelfReview = async (id: string, fetcher: typeof fetch = fetch) => {
  const review = await send('POST', `${selfPath(id)}/sign`, selfReviewSchema, {}, fetcher)
  announceChange()
  return review
}
