import type { Pool } from '../../db/pool.js'
import { sourceLabels } from '../sources.js'
import type { ApplicationStatus } from '../types.js'
import type { Scenario } from './call-prompts.js'
import { stepsOf } from './calls.js'
import { INVITE_DAYS } from './plan.js'
import type { TestStatus, TrialCall, TrialPlan, TrialStore } from './store.js'

export type CallBoardState = 'invited' | 'in_progress' | 'done' | 'expired' | 'failed'
export type CallBoardDecision = 'open' | 'advanced' | 'rejected' | 'withdrawn'

export type CallBoardSource = {
  trialId: string
  applicationId: string
  applicationStatus: ApplicationStatus
  applicationStage: string
  stage: string
  openingId: string
  openingTitle: string
  minScore: number | null
  stageKeys: string[]
  candidateName: string
  source: string | null
  status: string
  score: number | null
  invitedAt: string
  expiresAt: string
  completedAt: string | null
  consented: boolean
  plan: TrialPlan
  tests: { status: TestStatus; score: number | null; delivered: boolean }[]
  inviteDays: number
}

export type CallBoardRow = {
  trialId: string
  applicationId: string
  openingId: string
  openingTitle: string
  minScore: number | null
  candidateName: string
  source: string | null
  state: CallBoardState
  invitedAt: string
  expiresAt: string
  completedAt: string | null
  calls: { title: string; score: number | null; durationSeconds: number | null }[]
  exercise: { score: number | null; delivered: boolean } | null
  stepsDone: number
  steps: number
  score: number | null
  rank: number | null
  ranked: number
  decision: CallBoardDecision
  inviteDays: number
}

export function decisionOf(
  source: Pick<CallBoardSource, 'applicationStatus' | 'applicationStage' | 'stage' | 'stageKeys'>,
): CallBoardDecision {
  if (source.applicationStatus === 'hired') return 'advanced'
  if (source.applicationStatus !== 'active') return source.applicationStatus
  const { stageKeys } = source
  return stageKeys.indexOf(source.applicationStage) > stageKeys.indexOf(source.stage) ? 'advanced' : 'open'
}

function stateOf(source: CallBoardSource, started: boolean, now: Date): CallBoardState {
  if (source.status === 'done') return 'done'
  if (source.status === 'failed') return 'failed'
  if (source.status === 'expired' || Date.parse(source.expiresAt) <= now.getTime()) return 'expired'
  return source.consented || started ? 'in_progress' : 'invited'
}

export function callBoardRow(
  source: CallBoardSource,
  scenarios: readonly Scenario[],
  calls: TrialCall[],
  now: Date,
): Omit<CallBoardRow, 'rank' | 'ranked'> {
  const steps = stepsOf([...scenarios], calls, source.invitedAt)
  const delivered = source.tests.find((test) => test.delivered)
  const exercise = source.plan.exerciseId
    ? { score: delivered?.score ?? null, delivered: delivered !== undefined }
    : null
  return {
    trialId: source.trialId,
    applicationId: source.applicationId,
    openingId: source.openingId,
    openingTitle: source.openingTitle,
    minScore: source.minScore,
    candidateName: source.candidateName,
    source: source.source,
    state: stateOf(source, calls.length > 0 || source.tests.length > 0, now),
    invitedAt: source.invitedAt,
    expiresAt: source.expiresAt,
    completedAt: source.completedAt,
    calls: steps.map((step) => ({
      title: step.scenario.title,
      score: step.best?.score ?? null,
      durationSeconds: step.best?.durationSeconds ?? null,
    })),
    exercise,
    stepsDone: steps.filter((step) => step.best).length + (delivered ? 1 : 0),
    steps: steps.length + (exercise ? 1 : 0),
    score: source.status === 'done' ? source.score : null,
    decision: decisionOf(source),
    inviteDays: source.inviteDays,
  }
}

export function ranked(rows: readonly Omit<CallBoardRow, 'rank' | 'ranked'>[]): CallBoardRow[] {
  const scores = new Map<string, number[]>()
  for (const row of rows) {
    if (row.score === null) continue
    scores.set(row.openingId, [...(scores.get(row.openingId) ?? []), row.score])
  }
  return rows.map((row) => {
    const peers = scores.get(row.openingId) ?? []
    const { score } = row
    return {
      ...row,
      rank: score === null ? null : peers.filter((other) => other > score).length + 1,
      ranked: peers.length,
    }
  })
}

async function readSources(pool: Pool): Promise<CallBoardSource[]> {
  type Raw = Omit<CallBoardSource, 'invitedAt' | 'expiresAt' | 'completedAt' | 'minScore' | 'stageKeys'> & {
    invitedAt: Date
    expiresAt: Date
    completedAt: Date | null
    stages: { key: string; minScore?: number | null }[]
  }
  const { rows } = await pool.query<Raw>(
    `SELECT t.id AS "trialId", a.id AS "applicationId", a.status AS "applicationStatus",
            a.stage AS "applicationStage", t.stage, o.id AS "openingId", o.title AS "openingTitle", o.stages,
            coalesce(a.contact_name, c.name) AS "candidateName", a.source, t.status, t.score::float AS score,
            t.invited_at AS "invitedAt", t.expires_at AS "expiresAt", t.completed_at AS "completedAt",
            t.consent_at IS NOT NULL AS consented, t.plan, coalesce(s.tests, '[]') AS tests,
            coalesce(p.invite_days, $1)::int AS "inviteDays"
     FROM recruiting_trials t
     JOIN recruiting_applications a ON a.id = t.application_id
     JOIN recruiting_candidates c ON c.id = a.candidate_id
     JOIN recruiting_openings o ON o.id = a.opening_id
     LEFT JOIN recruiting_call_plans p ON p.opening_id = o.id
     LEFT JOIN LATERAL (
       SELECT jsonb_agg(jsonb_build_object(
         'status', e.status, 'score', e.score, 'delivered', e.delivered_at IS NOT NULL
       ) ORDER BY e.test_no) AS tests
       FROM recruiting_trial_exercise_tests e WHERE e.trial_id = t.id
     ) s ON true
     WHERE t.kind = 'sales_call'
     ORDER BY t.invited_at DESC, t.id
     LIMIT 1000`,
    [INVITE_DAYS],
  )
  return rows.map(({ stages, ...row }) => ({
    ...row,
    source: row.source ? (sourceLabels[row.source] ?? row.source) : null,
    minScore: stages.find((stage) => stage.key === row.stage)?.minScore ?? null,
    stageKeys: stages.map((stage) => stage.key),
    invitedAt: row.invitedAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
    completedAt: row.completedAt?.toISOString() ?? null,
  }))
}

export async function readCallBoard(pool: Pool, store: TrialStore, now: Date): Promise<CallBoardRow[]> {
  const sources = await readSources(pool)
  const [scenarios, calls] = await Promise.all([
    store.scenarios([...new Set(sources.flatMap((source) => source.plan.scenarioIds ?? []))]),
    store.callsOf(sources.map((source) => source.trialId)),
  ])
  const byId = new Map(scenarios.map((scenario) => [scenario.id, scenario]))
  return ranked(
    sources.map((source) =>
      callBoardRow(
        source,
        (source.plan.scenarioIds ?? []).flatMap((id) => byId.get(id) ?? []),
        calls.filter((call) => call.trialId === source.trialId),
        now,
      ),
    ),
  )
}
