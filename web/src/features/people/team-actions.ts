import { z } from 'zod'
import { ApiError, fetchJson } from '../../api/fetch-json.js'
import { withScope } from '../../app/team-scope.js'
import {
  cycleDetailSchema,
  cyclePath,
  cycleSchema,
  performancePath,
  type ReviewRow,
} from '../reviews/performance-api.js'
import { type ProbationSummary, probationPath, probationSummarySchema } from '../reviews/probation-api.js'
import { boardSchema, type PendingCard, timeApi } from '../time/api.js'

export type ProbationState = 'overdue' | 'waiting' | 'running'

export type MemberActions = {
  timeOff: number
  review: { cycleId: string; reviewId: string } | null
  probation: { state: ProbationState; date: string } | null
}

export type TeamActions = Record<string, MemberActions>

export type TeamActionsInput = {
  pending: readonly PendingCard[]
  reviews: readonly { cycleId: string; row: ReviewRow }[]
  periods: readonly ProbationSummary[]
}

const empty = (): MemberActions => ({ timeOff: 0, review: null, probation: null })

export function buildTeamActions(input: TeamActionsInput): TeamActions {
  const actions: TeamActions = {}
  const of = (personId: string) => {
    actions[personId] ??= empty()
    return actions[personId]
  }
  for (const card of input.pending) {
    if (card.canDecide) of(card.personId).timeOff += 1
  }
  for (const { cycleId, row } of input.reviews) {
    if (row.status === 'to_sign' && row.person) of(row.person.id).review ??= { cycleId, reviewId: row.id }
  }
  for (const period of input.periods) {
    if (period.status !== 'open' || !period.person) continue
    const state: ProbationState = period.overdue ? 'overdue' : period.waitingDecision ? 'waiting' : 'running'
    of(period.person.id).probation ??= { state, date: period.current?.dueOn ?? period.endsOn }
  }
  return actions
}

export function hasActions(actions: MemberActions | undefined): actions is MemberActions {
  return (
    actions !== undefined && (actions.timeOff > 0 || actions.review !== null || actions.probation !== null)
  )
}

const isRefused = (error: unknown) =>
  error instanceof ApiError && (error.status === 401 || error.status === 403)

async function orExample<T>(load: () => Promise<T[]>, example: () => Promise<T[]>): Promise<T[]> {
  try {
    return await load()
  } catch (error) {
    if (isRefused(error) || !import.meta.env.DEV) return []
    return example()
  }
}

async function loadPending(signal: AbortSignal): Promise<PendingCard[]> {
  const board = await fetchJson(`${timeApi}/time-off/board?scope=mine`, boardSchema, { signal })
  return board.pending
}

async function loadReviews(signal: AbortSignal): Promise<TeamActionsInput['reviews'][number][]> {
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

function loadPeriods(signal: AbortSignal): Promise<ProbationSummary[]> {
  return fetchJson(`${probationPath}?status=open`, z.array(probationSummarySchema), { signal })
}

const examples = () => import('./team-actions-example.js')

export async function loadTeamActions(signal: AbortSignal): Promise<TeamActions> {
  const [pending, reviews, periods] = await Promise.all([
    orExample(
      () => loadPending(signal),
      async () => (await examples()).examplePending(),
    ),
    orExample(
      () => loadReviews(signal),
      async () => (await examples()).exampleReviews(),
    ),
    orExample(
      () => loadPeriods(signal),
      async () => (await examples()).examplePeriods(),
    ),
  ])
  return buildTeamActions({ pending, reviews, periods })
}
