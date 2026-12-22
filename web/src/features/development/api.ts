import { z } from 'zod'
import {
  actionKinds,
  type PlanContent,
  planSources,
  planStatuses,
} from '../../../../src/development/model.js'
import { fetchJsonOr } from '../../api/fetch-json.js'
import { type ViewScope, withScope } from '../../app/team-scope.js'

const calendarDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const briefSchema = z.object({ id: z.string(), name: z.string(), preferredName: z.string().nullable() })
const personSchema = briefSchema.extend({
  positionTitle: z.string().nullable(),
  teamName: z.string().nullable(),
})

export const planSummarySchema = z.object({
  id: z.string(),
  person: personSchema.nullable(),
  leader: briefSchema.nullable(),
  source: z.enum(planSources),
  status: z.enum(planStatuses),
  actionsTotal: z.number().int(),
  actionsDone: z.number().int(),
  nextDueOn: calendarDate.nullable(),
  nextCheckInOn: calendarDate.nullable(),
  lastCheckInAt: z.string().nullable(),
  draftedAt: z.string().nullable(),
  approvedAt: z.string().nullable(),
  closedAt: z.string().nullable(),
  stalled: z.enum(['overdue', 'waiting_leader']).nullable(),
})
export type PlanSummary = z.infer<typeof planSummarySchema>

const actionSchema = z.object({
  key: z.string(),
  kind: z.enum(actionKinds),
  title: z.string(),
  detail: z.string(),
  dueOn: calendarDate,
  trackId: z.string().nullable(),
  mentorId: z.string().nullable(),
  doneAt: z.string().nullable(),
  trackTitle: z.string().nullable(),
  mentor: briefSchema.nullable(),
})
export type PlanActionView = z.infer<typeof actionSchema>

const goalSchema = z.object({
  key: z.string(),
  title: z.string(),
  why: z.string(),
  evidence: z.array(z.object({ label: z.string(), at: z.string().nullable() })),
  actions: z.array(actionSchema),
})
export type PlanGoalView = z.infer<typeof goalSchema>

export const planSchema = planSummarySchema.extend({
  content: z.object({ goals: z.array(goalSchema) }).nullable(),
  aiWritten: z.array(z.string()),
  mentorSuggestion: z.object({ person: briefSchema.nullable(), reason: z.string() }).nullable(),
  approvedBy: briefSchema.nullable(),
  canEdit: z.boolean(),
  canApprove: z.boolean(),
  canMarkActions: z.boolean(),
  canClose: z.boolean(),
})
export type Plan = z.infer<typeof planSchema>

export const developmentPath = '/api/development'
const planPath = (id: string) => `${developmentPath}/plans/${encodeURIComponent(id)}`

const dev = import.meta.env.DEV
const examples = () => import('./example.js')

export const teamPlansPath = '/me/team/development'
export const plansBase = (scope: ViewScope) => (scope === 'team' ? teamPlansPath : '/development')

export const loadPlans = (signal: AbortSignal, scope: ViewScope = 'all') =>
  fetchJsonOr(withScope(`${developmentPath}/plans`, scope), z.array(planSummarySchema), {
    signal,
    fallback: dev ? async () => (await examples()).examplePlans() : undefined,
  })

export type PlanCandidate = z.infer<typeof personSchema>

export const loadCandidates = (signal: AbortSignal, scope: ViewScope = 'all') =>
  fetchJsonOr(withScope(`${developmentPath}/candidates`, scope), z.array(personSchema), {
    signal,
    fallback: dev ? async () => (await examples()).exampleCandidates() : undefined,
  })

export const loadPlan =
  (id: string, scope: ViewScope = 'all') =>
  (signal: AbortSignal) =>
    fetchJsonOr(withScope(planPath(id), scope), planSchema, {
      signal,
      fallback: dev ? async () => (await examples()).examplePlan(id) : undefined,
    })

export const loadMine = (signal: AbortSignal) =>
  fetchJsonOr(`${developmentPath}/mine`, z.array(planSchema), {
    signal,
    fallback: dev ? async () => (await examples()).exampleMine() : undefined,
  })

export class DevelopmentRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | null,
  ) {
    super(`development request failed with ${status}`)
  }
}

async function send(method: 'POST' | 'PUT', path: string, payload: unknown, fetcher: typeof fetch) {
  const response = await fetcher(path, {
    method,
    credentials: 'same-origin',
    headers: { accept: 'application/json', 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  })
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: unknown } | null
    throw new DevelopmentRequestError(response.status, typeof body?.error === 'string' ? body.error : null)
  }
  return planSchema.parse(await response.json())
}

export function contentOf(plan: Plan): PlanContent {
  return {
    goals: (plan.content?.goals ?? []).map((goal) => ({
      key: goal.key,
      title: goal.title,
      why: goal.why,
      actions: goal.actions.map((action) => ({
        key: action.key,
        kind: action.kind,
        title: action.title,
        detail: action.detail,
        dueOn: action.dueOn,
        trackId: action.trackId,
        mentorId: action.mentorId,
        doneAt: action.doneAt,
      })),
    })),
  }
}

export const savePlan = (id: string, content: PlanContent, fetcher: typeof fetch = fetch) =>
  send('PUT', planPath(id), content, fetcher)

export const approvePlan = (id: string, fetcher: typeof fetch = fetch) =>
  send('POST', `${planPath(id)}/approve`, {}, fetcher)

export const closePlan = (id: string, fetcher: typeof fetch = fetch) =>
  send('POST', `${planPath(id)}/close`, {}, fetcher)

export const markAction = (id: string, key: string, done: boolean, fetcher: typeof fetch = fetch) =>
  send('PUT', `${planPath(id)}/actions/${encodeURIComponent(key)}`, { done }, fetcher)

export const requestPlan = (personId: string, fetcher: typeof fetch = fetch) =>
  send('POST', `${developmentPath}/plans`, { personId }, fetcher)
