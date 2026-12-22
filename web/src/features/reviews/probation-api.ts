import { z } from 'zod'
import { ApiError, fetchJsonOr } from '../../api/fetch-json.js'
import type { Session } from '../../session/session.js'

const calendarDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

const briefSchema = z.object({ id: z.string(), name: z.string(), preferredName: z.string().nullable() })

export const periodStatuses = ['open', 'confirmed', 'ended', 'cancelled'] as const
export const checkpointStatuses = ['scheduled', 'asking', 'ready', 'decided', 'missed', 'closed'] as const

export const probationSummarySchema = z.object({
  id: z.string(),
  person: briefSchema
    .extend({ positionTitle: z.string().nullable(), teamName: z.string().nullable() })
    .nullable(),
  leader: briefSchema.nullable(),
  startDate: calendarDate,
  day: z.number().int(),
  lastDay: z.number().int(),
  endsOn: calendarDate,
  status: z.enum(periodStatuses),
  current: z
    .object({
      day: z.number().int(),
      dueOn: calendarDate,
      status: z.enum(checkpointStatuses),
      held: z.boolean(),
    })
    .nullable(),
  risk: z.boolean().nullable(),
  waitingDecision: z.boolean(),
  overdue: z.boolean(),
})
export type ProbationSummary = z.infer<typeof probationSummarySchema>

export const readingSchema = z.object({
  rows: z.array(
    z.object({
      topic: z.string(),
      atHiring: z.string().nullable(),
      today: z.string(),
      signal: z.enum(['ok', 'watch', 'risk']),
    }),
  ),
  risk: z.boolean(),
  riskReason: z.string().nullable(),
  suggestion: z.string().nullable(),
  summary: z.string(),
})
export type Reading = z.infer<typeof readingSchema>

export const hiringSchema = z.object({
  applicationId: z.string(),
  openingTitle: z.string(),
  screening: z
    .object({
      score: z.number(),
      summary: z.string(),
      criteria: z.array(z.object({ criterion: z.string(), met: z.boolean(), note: z.string() })),
    })
    .nullable(),
  trials: z.array(
    z.object({
      kind: z.enum(['sales_call', 'coding']),
      stage: z.string(),
      score: z.number().nullable(),
      summary: z.string(),
      criteria: z.array(z.object({ label: z.string(), score: z.number() })),
      at: z.string().nullable(),
    }),
  ),
})
export type Hiring = z.infer<typeof hiringSchema>

export const checkpointSchema = z.object({
  id: z.string(),
  day: z.number().int(),
  askOn: calendarDate,
  readOn: calendarDate,
  dueOn: calendarDate,
  status: z.enum(checkpointStatuses),
  held: z.boolean(),
  checkins: z.array(
    z.object({
      respondent: z.enum(['person', 'leader']),
      person: briefSchema.nullable(),
      askedAt: z.string().nullable(),
      answeredAt: z.string().nullable(),
      answer: z.string().nullable(),
    }),
  ),
  reading: readingSchema.nullable(),
  readAt: z.string().nullable(),
  decision: z.enum(['continue', 'end']).nullable(),
  decisionNote: z.string().nullable(),
  decidedBy: briefSchema.nullable(),
  decidedAt: z.string().nullable(),
  calledAt: z.string().nullable(),
  overdueCalledAt: z.string().nullable(),
})
export type Checkpoint = z.infer<typeof checkpointSchema>

export const probationDetailSchema = probationSummarySchema.extend({
  source: z.enum(['admission', 'people_team']),
  partner: briefSchema.nullable(),
  closedAt: z.string().nullable(),
  cancelReason: z.string().nullable(),
  hiring: hiringSchema.nullable(),
  activity: z.object({
    oneOnOnes: z.number().int(),
    lastOneOnOneAt: z.string().nullable(),
    feedbacksReceived: z.number().int(),
  }),
  canDecide: z.boolean(),
  canCancel: z.boolean(),
  checkpoints: z.array(checkpointSchema),
})
export type ProbationDetail = z.infer<typeof probationDetailSchema>

export const probationCandidateSchema = z.object({
  person: briefSchema.extend({ positionTitle: z.string().nullable(), teamName: z.string().nullable() }),
  leader: briefSchema.nullable(),
  startDate: calendarDate,
  day: z.number().int(),
  nextCheckpoint: z.object({ day: z.number().int(), dueOn: calendarDate }),
})
export type ProbationCandidate = z.infer<typeof probationCandidateSchema>

export type ListFilter = 'open' | 'all'

export const probationPath = '/api/reviews/probation'
const listPath = (status: ListFilter) => `${probationPath}?status=${status}`
const detailPath = (id: string) => `${probationPath}/${encodeURIComponent(id)}`

const listSchema = z.array(probationSummarySchema)
const dev = import.meta.env.DEV
const examples = () => import('./probation-example.js')

export const loadProbationList = (status: ListFilter, session: Session) => (signal: AbortSignal) =>
  fetchJsonOr(listPath(status), listSchema, {
    signal,
    fallback: dev ? async () => (await examples()).exampleList(status, session) : undefined,
  })

export const loadProbationCandidates = (session: Session) => (signal: AbortSignal) =>
  fetchJsonOr(`${probationPath}/candidates`, z.array(probationCandidateSchema), {
    signal,
    fallback: dev ? async () => (await examples()).exampleCandidates(session) : undefined,
  })

export const loadProbationDetail = (id: string, session: Session) => (signal: AbortSignal) =>
  fetchJsonOr(detailPath(id), probationDetailSchema, {
    signal,
    fallback: dev ? async () => (await examples()).exampleDetail(id, session) : undefined,
  })

export function latestOf(periods: readonly ProbationSummary[], personId: string): ProbationSummary | null {
  const own = periods.filter((period) => period.person?.id === personId)
  return (
    own.find((period) => period.status === 'open') ??
    [...own].sort((a, b) => b.startDate.localeCompare(a.startDate))[0] ??
    null
  )
}

export const loadProbationOf = (personId: string, session: Session) => async (signal: AbortSignal) => {
  const periods = await loadProbationList('all', session)(signal)
  const latest = latestOf(periods, personId)
  return latest ? loadProbationDetail(latest.id, session)(signal) : null
}

export type QuestionGroup = 'person' | 'leader'
export type ExtraQuestions = Record<QuestionGroup, string[]>

const questionPartSchema = z.object({
  questions: z.array(z.string()),
  approvedAt: z.string().nullable(),
  draft: z.object({ questions: z.array(z.string()), suggested: z.boolean() }).nullable(),
})
export type QuestionPart = z.infer<typeof questionPartSchema>

const questionsStateSchema = z.object({ person: questionPartSchema, leader: questionPartSchema })
export type QuestionsState = z.infer<typeof questionsStateSchema>

const extraQuestionsPath = `${probationPath}/questions`

export const loadExtraQuestions = (signal: AbortSignal) =>
  fetchJsonOr(extraQuestionsPath, questionsStateSchema, {
    signal,
    fallback: dev ? async () => (await examples()).exampleQuestions() : undefined,
  })

export const saveQuestionDraft = (respondent: QuestionGroup, questions: string[], fetcher?: typeof fetch) =>
  sendQuestions('PUT', `${extraQuestionsPath}/draft`, { respondent, questions }, fetcher)

export const approveQuestions = (respondent: QuestionGroup, questions: string[], fetcher?: typeof fetch) =>
  sendQuestions('PUT', extraQuestionsPath, { respondent, questions }, fetcher)

export const removeLeaderQuestions = (fetcher?: typeof fetch) =>
  sendQuestions('DELETE', `${extraQuestionsPath}/leader`, undefined, fetcher)

async function sendQuestions(
  method: 'PUT' | 'DELETE',
  path: string,
  payload: { respondent: QuestionGroup; questions: string[] } | undefined,
  fetcher: typeof fetch = fetch,
): Promise<QuestionsState> {
  const response = await fetcher(path, {
    method,
    credentials: 'same-origin',
    headers: { accept: 'application/json', 'content-type': 'application/json' },
    body: payload && JSON.stringify(payload),
  })
  if (!response.ok) throw new ProbationRequestError(response.status, null)
  return questionsStateSchema.parse(await response.json())
}

export class ProbationRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | null,
  ) {
    super(`probation request failed with ${status}`)
  }
}

async function send(path: string, payload: unknown, fetcher: typeof fetch): Promise<ProbationDetail> {
  const response = await fetcher(path, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { accept: 'application/json', 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  })
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: unknown } | null
    throw new ProbationRequestError(response.status, typeof body?.error === 'string' ? body.error : null)
  }
  return probationDetailSchema.parse(await response.json())
}

export type Decision = 'continue' | 'end'

export const decideCheckpoint = (
  id: string,
  day: number,
  input: { decision: Decision; note?: string },
  fetcher: typeof fetch = fetch,
) => send(`${detailPath(id)}/checkpoints/${day}/decision`, input, fetcher)

export const startProbation = (personId: string, fetcher: typeof fetch = fetch) =>
  send(probationPath, { personId }, fetcher)

export const cancelProbation = (id: string, reason: string, fetcher: typeof fetch = fetch) =>
  send(`${detailPath(id)}/cancel`, { reason }, fetcher)

export const isForbidden = (error: unknown) => error instanceof ApiError && error.status === 403
