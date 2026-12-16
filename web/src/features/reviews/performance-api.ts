import { z } from 'zod'
import {
  axes,
  type CycleInput,
  evidenceKinds,
  levelSchema,
  type ReviewContent,
  reviewModelSchema,
} from '../../../../src/reviews/performance/model.js'
import { fetchJsonOr } from '../../api/fetch-json.js'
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

export const cycleSchema = z.object({
  id: z.string(),
  name: z.string(),
  periodStart: calendarDate,
  periodEnd: calendarDate,
  signBy: calendarDate,
  calibrationOn: calendarDate,
  conversationsBy: calendarDate,
  minTenureDays: z.number().int(),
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
  }),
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

export const performancePath = '/api/reviews/performance'
const cyclePath = (id: string) => `${performancePath}/cycles/${encodeURIComponent(id)}`
const reviewPath = (id: string) => `${performancePath}/${encodeURIComponent(id)}`

const dev = import.meta.env.DEV
const examples = () => import('./performance-example.js')

export const followsAllCycles = (session: Session) => session.roles.includes('people_team')

export const loadCycles = (signal: AbortSignal) =>
  fetchJsonOr(`${performancePath}/cycles`, z.array(cycleSchema), {
    signal,
    fallback: dev ? async () => (await examples()).exampleCycles() : undefined,
  })

export const loadStarterModel = (signal: AbortSignal) =>
  fetchJsonOr(`${performancePath}/cycles/model`, reviewModelSchema, {
    signal,
    fallback: dev ? async () => (await examples()).exampleModel() : undefined,
  })

export const loadCycle = (id: string, session: Session) => (signal: AbortSignal) =>
  fetchJsonOr(cyclePath(id), cycleDetailSchema, {
    signal,
    fallback: dev ? async () => (await examples()).exampleCycle(id, session) : undefined,
  })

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

export class PerformanceRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | null,
  ) {
    super(`performance request failed with ${status}`)
  }
}

async function send<Schema extends z.ZodType>(
  method: 'POST' | 'PUT',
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

export const signReview = (id: string, fetcher: typeof fetch = fetch) =>
  send('POST', `${reviewPath(id)}/sign`, reviewSchema, {}, fetcher)

export const calibrateReview = (id: string, cell: Cell, fetcher: typeof fetch = fetch) =>
  send('PUT', `${reviewPath(id)}/placement`, reviewSchema, cell, fetcher)

export const closeReview = (id: string, fetcher: typeof fetch = fetch) =>
  send('POST', `${reviewPath(id)}/close`, reviewSchema, {}, fetcher)
