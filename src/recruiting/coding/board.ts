import type { Pool } from '../../db/pool.js'
import type { TrialPlan } from '../trials/store.js'
import type { CodingDecision, SessionStatus } from './store.js'

const WEEK_MS = 7 * 86_400_000
const LIVE: readonly SessionStatus[] = ['starting', 'running', 'grading']

export type BoardState = 'waiting' | 'live' | 'review' | 'decided' | 'failed' | 'expired'

type BoardAttempt = {
  id: string
  position: number
  status: SessionStatus
  challengeId: string | null
  spentUsd: number
  budgetUsd: number
  startedAt: string
  finishedAt: string | null
  decision: CodingDecision | null
  passed: number
  checks: number
  reviewers: string[]
}

export type BoardSource = {
  trialId: string
  applicationId: string
  applicationActive: boolean
  openingId: string
  openingTitle: string
  candidateName: string
  status: string
  invitedAt: string
  expiresAt: string
  plan: TrialPlan
  attempts: BoardAttempt[]
}

export type BoardRow = {
  trialId: string
  applicationId: string
  openingId: string
  openingTitle: string
  candidateName: string
  state: BoardState
  challenges: string[]
  format: 'live' | 'home'
  minutes: number | null
  position: number
  spentUsd: number
  budgetUsd: number | null
  invitedAt: string
  expiresAt: string
  scheduledAt: string | null
  startedAt: string | null
  finishedAt: string | null
  passed: number
  checks: number
  decision: CodingDecision | null
  reviewed: number
  reviewedByMe: boolean
  liveAttemptId: string | null
}

export type BoardSet = {
  challenges: string[]
  invited: number
  took: number
  reviewed: number
  advanced: number
  lastInvitedAt: string
  lastTrialId: string
}

export type Board = {
  rows: BoardRow[]
  sets: BoardSet[]
  week: { invited: number; notStarted: number }
  month: { spentUsd: number; limitUsd: number }
}

type ChallengeFacts = { title: string; minutes: number; budgetUsd: number }

export function boardState(source: BoardSource, now: Date): BoardState {
  const { attempts } = source
  if (attempts.some((attempt) => LIVE.includes(attempt.status))) return 'live'
  if (attempts.some((attempt) => attempt.decision)) return 'decided'
  if (attempts.some((attempt) => attempt.status === 'done'))
    return source.applicationActive ? 'review' : 'decided'
  if (source.status === 'failed') return 'failed'
  return source.status === 'invited' &&
    Date.parse(source.expiresAt) > now.getTime() &&
    source.applicationActive
    ? 'waiting'
    : 'expired'
}

const plannedIds = (source: BoardSource): string[] => {
  const planned = source.plan.challengeIds ?? (source.plan.challengeId ? [source.plan.challengeId] : [])
  if (planned.length) return planned
  return [...new Set(source.attempts.flatMap((attempt) => attempt.challengeId ?? []))]
}

export function boardRow(
  source: BoardSource,
  challenges: ReadonlyMap<string, ChallengeFacts>,
  viewerId: string,
  now: Date,
): BoardRow {
  const ids = plannedIds(source)
  const known = ids.flatMap((id) => challenges.get(id) ?? [])
  const done = source.attempts.filter((attempt) => attempt.status === 'done')
  const latest = source.attempts.at(-1)
  const reviewers = new Set(source.attempts.flatMap((attempt) => attempt.reviewers))
  const sum = (pick: (facts: ChallengeFacts) => number) =>
    known.length ? known.reduce((total, facts) => total + pick(facts), 0) : null
  return {
    trialId: source.trialId,
    applicationId: source.applicationId,
    openingId: source.openingId,
    openingTitle: source.openingTitle,
    candidateName: source.candidateName,
    state: boardState(source, now),
    challenges: known.map((facts) => facts.title),
    format: source.plan.format ?? 'home',
    minutes: source.plan.minutes ?? sum((facts) => facts.minutes),
    position: latest?.position ?? 0,
    spentUsd: source.attempts.reduce((total, attempt) => total + attempt.spentUsd, 0),
    budgetUsd: source.plan.budgetUsd ?? sum((facts) => facts.budgetUsd),
    invitedAt: source.invitedAt,
    expiresAt: source.expiresAt,
    scheduledAt: source.plan.scheduledAt ?? null,
    startedAt: source.attempts[0]?.startedAt ?? null,
    finishedAt: latest?.finishedAt ?? null,
    passed: done.reduce((total, attempt) => total + attempt.passed, 0),
    checks: done.reduce((total, attempt) => total + attempt.checks, 0),
    decision: source.attempts.findLast((attempt) => attempt.decision)?.decision ?? null,
    reviewed: reviewers.size,
    reviewedByMe: reviewers.has(viewerId),
    liveAttemptId: source.attempts.find((attempt) => LIVE.includes(attempt.status))?.id ?? null,
  }
}

export function boardSets(rows: readonly BoardRow[]): BoardSet[] {
  const sets = new Map<string, BoardSet>()
  for (const row of rows) {
    if (!row.challenges.length) continue
    const key = JSON.stringify(row.challenges)
    const set = sets.get(key) ?? {
      challenges: row.challenges,
      invited: 0,
      took: 0,
      reviewed: 0,
      advanced: 0,
      lastInvitedAt: row.invitedAt,
      lastTrialId: row.trialId,
    }
    set.invited += 1
    if (row.startedAt) set.took += 1
    if (row.reviewed || row.decision) set.reviewed += 1
    if (row.decision === 'advance') set.advanced += 1
    if (row.invitedAt > set.lastInvitedAt) {
      set.lastInvitedAt = row.invitedAt
      set.lastTrialId = row.trialId
    }
    sets.set(key, set)
  }
  return [...sets.values()].sort((a, b) => b.lastInvitedAt.localeCompare(a.lastInvitedAt))
}

export function weekOf(rows: readonly BoardRow[], now: Date): Board['week'] {
  const recent = rows.filter((row) => Date.parse(row.invitedAt) > now.getTime() - WEEK_MS)
  return { invited: recent.length, notStarted: recent.filter((row) => row.state === 'waiting').length }
}

export async function readBoardSources(pool: Pool): Promise<BoardSource[]> {
  const { rows } = await pool.query<
    Omit<BoardSource, 'invitedAt' | 'expiresAt'> & { invitedAt: Date; expiresAt: Date }
  >(
    `SELECT t.id AS "trialId", a.id AS "applicationId", a.status = 'active' AS "applicationActive",
            o.id AS "openingId", o.title AS "openingTitle", coalesce(a.contact_name, c.name) AS "candidateName",
            t.status, t.invited_at AS "invitedAt", t.expires_at AS "expiresAt", t.plan,
            coalesce(s.attempts, '[]') AS attempts
     FROM recruiting_trials t
     JOIN recruiting_applications a ON a.id = t.application_id
     JOIN recruiting_candidates c ON c.id = a.candidate_id
     JOIN recruiting_openings o ON o.id = a.opening_id
     LEFT JOIN LATERAL (
       SELECT jsonb_agg(jsonb_build_object(
         'id', s.id, 'position', s.position, 'status', s.status, 'challengeId', s.challenge_id,
         'spentUsd', s.spent_usd, 'budgetUsd', s.budget_usd,
         'startedAt', s.started_at, 'finishedAt', s.finished_at, 'decision', s.decision,
         'passed', (SELECT coalesce(sum(coalesce((r->'tests'->>'passed')::int, (r->>'passed')::boolean::int)), 0)
                    FROM jsonb_array_elements(coalesce(s.checks_result, '[]')) r),
         'checks', (SELECT coalesce(sum(coalesce((r->'tests'->>'total')::int, 1)), 0)
                    FROM jsonb_array_elements(coalesce(s.checks_result, '[]')) r),
         'reviewers', (SELECT coalesce(jsonb_agg(r.reviewer_id), '[]') FROM recruiting_coding_reviews r
                       WHERE r.session_id = s.id)
       ) ORDER BY s.started_at, s.position, s.id) AS attempts
       FROM recruiting_coding_sessions s WHERE s.trial_id = t.id AND NOT s.practice
     ) s ON true
     WHERE t.kind = 'coding' AND t.external_id LIKE 'coding:%'
     ORDER BY t.invited_at DESC, t.id
     LIMIT 1000`,
  )
  return rows.map((row) => ({
    ...row,
    invitedAt: row.invitedAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
  }))
}
