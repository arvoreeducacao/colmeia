import { z } from 'zod'
import { alertReasons, alertStatuses, confidences, goalStatuses } from '../../../../src/goals/model.js'
import { fetchJsonOr } from '../../api/fetch-json.js'
import type { Session } from '../../session/session.js'

const calendarDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const briefSchema = z.object({ id: z.string(), name: z.string(), preferredName: z.string().nullable() })
const teamSchema = z.object({ id: z.string(), name: z.string() })

export const goalSchema = z.object({
  id: z.string(),
  kind: z.enum(['team', 'person']),
  team: teamSchema.nullable(),
  person: briefSchema.nullable(),
  owner: briefSchema.nullable(),
  status: z.enum(goalStatuses),
  title: z.string(),
  measure: z.string(),
  why: z.string(),
  evidence: z.array(z.object({ label: z.string(), at: z.string().nullable() })),
  aiWritten: z.array(z.enum(['title', 'measure', 'why'])),
  progress: z.number().int(),
  confidence: z.enum(confidences).nullable(),
  note: z.string().nullable(),
  projected: z.number().int().nullable(),
  risk: z.enum(alertReasons).nullable(),
  nextUpdateOn: calendarDate.nullable(),
  lastUpdateAt: z.string().nullable(),
  linkedPlan: z.boolean(),
  developmentPlanId: z.string().nullable(),
  canEdit: z.boolean(),
  canApprove: z.boolean(),
  canUpdate: z.boolean(),
  canFinish: z.boolean(),
})
export type Goal = z.infer<typeof goalSchema>

export const cycleSchema = z.object({
  id: z.string(),
  name: z.string(),
  startsOn: calendarDate,
  endsOn: calendarDate,
  updateEveryDays: z.number().int(),
  elapsed: z.number(),
})
export type GoalCycle = z.infer<typeof cycleSchema>

export const alertSchema = z.object({
  id: z.string(),
  goalId: z.string(),
  reason: z.enum(alertReasons),
  status: z.enum(alertStatuses),
  sent: z.boolean(),
  message: z.string(),
  createdAt: z.string(),
  decidedAt: z.string().nullable(),
  leader: briefSchema.nullable(),
  owner: briefSchema.nullable(),
  title: z.string(),
  team: teamSchema.nullable(),
  why: z.string(),
})
export type GoalAlert = z.infer<typeof alertSchema>

export const proposalSchema = z.object({
  name: z.string(),
  startsOn: calendarDate,
  endsOn: calendarDate,
  updateEveryDays: z.number().int(),
  teams: z.number().int(),
  previousCycle: z.object({ id: z.string(), name: z.string() }).nullable(),
})
export type CycleProposal = z.infer<typeof proposalSchema>

export const overviewSchema = z.object({
  cycle: cycleSchema.nullable(),
  proposal: proposalSchema.nullable(),
  canManage: z.boolean(),
  goals: z.array(goalSchema),
  alerts: z.array(alertSchema),
  reports: z.array(briefSchema),
})
export type GoalsOverview = z.infer<typeof overviewSchema>

export const goalDetailSchema = goalSchema.extend({
  cycle: cycleSchema,
  updates: z.array(
    z.object({
      id: z.string(),
      author: briefSchema.nullable(),
      progress: z.number().int(),
      confidence: z.enum(confidences),
      comment: z.string(),
      createdAt: z.string(),
    }),
  ),
})
export type GoalDetail = z.infer<typeof goalDetailSchema>

export const goalsPath = '/api/goals'
const itemPath = (id: string) => `${goalsPath}/items/${encodeURIComponent(id)}`

export const managesGoals = (session: Session) =>
  session.roles.some((role) => role === 'people_team' || role === 'admin')

const dev = import.meta.env.DEV
const examples = () => import('./example.js')

export const loadOverview = (signal: AbortSignal) =>
  fetchJsonOr(goalsPath, overviewSchema, {
    signal,
    fallback: dev ? async () => (await examples()).exampleOverview() : undefined,
  })

export const loadGoal = (id: string) => (signal: AbortSignal) =>
  fetchJsonOr(itemPath(id), goalDetailSchema, {
    signal,
    fallback: dev ? async () => (await examples()).exampleGoal(id) : undefined,
  })

export class GoalsRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | null,
  ) {
    super(`goals request failed with ${status}`)
  }
}

async function send<Schema extends z.ZodType>(
  method: 'POST' | 'PUT',
  path: string,
  payload: unknown,
  schema: Schema,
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
    throw new GoalsRequestError(response.status, typeof body?.error === 'string' ? body.error : null)
  }
  return schema.parse(await response.json())
}

export type GoalText = { title: string; measure: string; why: string }

export const openCycle = (
  input: { name: string; startsOn: string; endsOn: string },
  fetcher: typeof fetch = fetch,
) => send('POST', `${goalsPath}/cycles`, input, overviewSchema, fetcher)

export const closeCycle = (id: string, fetcher: typeof fetch = fetch) =>
  send('POST', `${goalsPath}/cycles/${encodeURIComponent(id)}/close`, {}, overviewSchema, fetcher)

export type AlertMove = 'approve' | 'dismiss' | 'undo'

export const decideAlert = (id: string, move: AlertMove, message?: string, fetcher: typeof fetch = fetch) =>
  move === 'undo'
    ? send('POST', `${goalsPath}/alerts/${encodeURIComponent(id)}/undo`, {}, overviewSchema, fetcher)
    : send(
        'POST',
        `${goalsPath}/alerts/${encodeURIComponent(id)}/decide`,
        message === undefined ? { decision: move } : { decision: move, message },
        overviewSchema,
        fetcher,
      )

export const saveGoal = (id: string, text: GoalText, fetcher: typeof fetch = fetch) =>
  send('PUT', itemPath(id), text, goalDetailSchema, fetcher)

export const approveGoal = (id: string, fetcher: typeof fetch = fetch) =>
  send('POST', `${itemPath(id)}/approve`, {}, goalDetailSchema, fetcher)

export const finishGoal = (id: string, status: 'done' | 'dropped', fetcher: typeof fetch = fetch) =>
  send('POST', `${itemPath(id)}/finish`, { status }, goalDetailSchema, fetcher)

export const updateGoal = (
  id: string,
  input: { progress: number; confidence: (typeof confidences)[number]; comment: string },
  fetcher: typeof fetch = fetch,
) => send('POST', `${itemPath(id)}/updates`, input, goalDetailSchema, fetcher)

export const createPersonGoal = (
  input: GoalText & { personId: string; linkPlan: boolean },
  fetcher: typeof fetch = fetch,
) => send('POST', `${goalsPath}/items`, input, goalDetailSchema, fetcher)
