import { randomUUID } from 'node:crypto'
import type { Pool } from '../../db/pool.js'
import type { Stage } from '../../flows/types.js'
import type { Reader } from '../../security/audit.js'
import { RecentReads } from '../../security/recent-reads.js'
import type { FieldVault, SealedRef } from '../../security/vault.js'
import type { TrialSession } from '../trials/store.js'
import { CodingActivity } from './activity.js'
import { type BoardSource, readBoardSources } from './board.js'
import type {
  Challenge,
  ChallengeCheckReport,
  ChallengeInput,
  ChallengeSettings,
  ChallengeStatus,
  ListedChallenge,
} from './challenge.js'
import { canPublish } from './challenge.js'
import type { Defense } from './defense.js'
import { freePractice } from './free-practice.js'
import { type CodingLocale, codingLocaleOf } from './locale.js'
import { hasRemote, withoutKeys } from './mcp-servers.js'
import { DEFAULT_PREP_KIT, type PrepKit, prepKitSchema } from './prep.js'
import {
  type CandidateSetup,
  EMPTY_SETUP,
  type SetupInstall,
  setupInstallSchema,
  setupSchema,
} from './setup.js'
import type { TestCounts } from './visible-tests.js'

export type SessionStatus = 'starting' | 'running' | 'grading' | 'done' | 'failed'

export type CheckResult = {
  name: string
  passed: boolean
  exitCode: number
  output: string
  tests?: TestCounts
}

export type Evaluation = {
  summary: string
  criteria: { label: string; score: number; comment: string }[]
  strengths: string[]
  concerns: string[]
  aiScore: number
  checksScore: number
}

export type CodingSession = {
  id: string
  trialId: string
  candidateId: string
  challengeId: string | null
  locale: CodingLocale
  model: string | null
  status: SessionStatus
  taskArn: string | null
  sealedTaskArn: string | null
  agentHost: string | null
  budgetUsd: number
  spentUsd: number
  checksResult: CheckResult[] | null
  evaluation: Evaluation | null
  score: number | null
  error: string | null
  startedAt: string
  restartedAt: string | null
  deadlineAt: string
  submittedAt: string | null
  finishedAt: string | null
  aiCutAt: string | null
  extraMinutes: number
  position: number
  practice: boolean
  browserKeyHash: string | null
  browserReleasedAt: string | null
  decision: CodingDecision | null
  decidedBy: string | null
  decidedAt: string | null
}

export type CodingDecision = 'advance' | 'talk' | 'reject'

export type ReviewInput = {
  criteria: { label: string; score: number }[]
  traps: { label: string; caught: boolean }[]
  comment: string | null
}

export type CodingReview = ReviewInput & {
  reviewerId: string
  createdAt: string
  updatedAt: string
}

export type CodingEventKind =
  | 'extend'
  | 'cut_ai'
  | 'end'
  | 'paste'
  | 'test_run'
  | 'file_open'
  | 'browse'
  | 'file_save'
  | 'agent_open'
  | 'agent_rename'
  | 'agent_merge'
  | 'agent_close'
  | 'restart'
  | 'browser_release'
  | 'browser_change'

export type CandidateAgent = {
  key: string
  name: string
  createdAt: string
  mergedAt: string | null
  closedAt: string | null
  hasRecording: boolean
  changes: AgentChanges | null
}

export type ChangeSummary = { files: string[]; added: number; removed: number }
export type AgentChanges = { merged: ChangeSummary | null; pending: ChangeSummary | null }

export type PrepProgress = { sectionsRead: string[]; stepsDone: string[]; openedAt: string; seenAt: string }

export type CodingEvent = {
  id: string
  kind: CodingEventKind
  actorId: string | null
  data: Record<string, unknown>
  createdAt: string
}

export type RemarkKind = 'message' | 'note'

export type CodingRemark = {
  id: string
  kind: RemarkKind
  authorId: string
  atSeconds: number
  text: string
  createdAt: string
}

export type AiCallInput = {
  agent: string
  model: string
  prompt: string | null
  response: string | null
  tools: string[]
  inputTokens: number
  outputTokens: number
  costUsd: number
  status: number
}

export type AiCall = Omit<AiCallInput, 'prompt' | 'response'> & {
  id: string
  prompt: string | null
  response: string | null
  createdAt: string
}

type ChallengeRow = {
  id: string
  title: string
  brief: string
  starter_files: Challenge['starterFiles']
  setup_command: string | null
  visible_command: string | null
  hidden_files: Challenge['hiddenFiles']
  checks: Challenge['checks']
  rubric: string
  model: string
  duration_minutes: number
  budget_usd: string
  traps: Challenge['traps']
  reference_files: Challenge['referenceFiles']
  check_report: ChallengeCheckReport | null
  check_task_arn: string | null
  status: Challenge['status']
  area: string | null
  level: Challenge['level']
  kind: Challenge['kind']
  created_at: Date
}

type SessionRow = {
  id: string
  trial_id: string
  candidate_id: string
  challenge_id: string | null
  locale: string | null
  plan_model: string | null
  status: SessionStatus
  task_arn: string | null
  sealed_task_arn: string | null
  agent_host: string | null
  budget_usd: string
  spent_usd: string
  checks_result: CheckResult[] | null
  evaluation: Evaluation | null
  score: string | null
  error: string | null
  started_at: Date
  restarted_at: Date | null
  deadline_at: Date
  submitted_at: Date | null
  finished_at: Date | null
  ai_cut_at: Date | null
  extra_minutes: number
  position: number
  practice: boolean
  browser_key_hash: string | null
  browser_released_at: Date | null
  decision: CodingDecision | null
  decided_by: string | null
  decided_at: Date | null
}

const iso = (value: Date | null) => (value ? value.toISOString() : null)

function challengeFromRow(row: ChallengeRow): Challenge {
  return {
    id: row.id,
    title: row.title,
    brief: row.brief,
    starterFiles: row.starter_files,
    setupCommand: row.setup_command,
    visibleCommand: row.visible_command,
    hiddenFiles: row.hidden_files,
    checks: row.checks,
    rubric: row.rubric,
    model: row.model,
    durationMinutes: row.duration_minutes,
    budgetUsd: Number(row.budget_usd),
    traps: row.traps,
    referenceFiles: row.reference_files,
    checkReport: row.check_report,
    checkTaskArn: row.check_task_arn,
    status: row.status,
    area: row.area,
    level: row.level,
    kind: row.kind,
    createdAt: row.created_at.toISOString(),
  }
}

function sessionFromRow(row: SessionRow): CodingSession {
  return {
    id: row.id,
    trialId: row.trial_id,
    candidateId: row.candidate_id,
    challengeId: row.challenge_id,
    locale: codingLocaleOf(row.locale),
    model: row.plan_model,
    status: row.status,
    taskArn: row.task_arn,
    sealedTaskArn: row.sealed_task_arn,
    agentHost: row.agent_host,
    budgetUsd: Number(row.budget_usd),
    spentUsd: Number(row.spent_usd),
    checksResult: row.checks_result,
    evaluation: row.evaluation,
    score: row.score === null ? null : Number(row.score),
    error: row.error,
    startedAt: row.started_at.toISOString(),
    restartedAt: iso(row.restarted_at),
    deadlineAt: row.deadline_at.toISOString(),
    submittedAt: iso(row.submitted_at),
    finishedAt: iso(row.finished_at),
    aiCutAt: iso(row.ai_cut_at),
    extraMinutes: row.extra_minutes,
    position: row.position,
    practice: row.practice,
    browserKeyHash: row.browser_key_hash,
    browserReleasedAt: iso(row.browser_released_at),
    decision: row.decision,
    decidedBy: row.decided_by,
    decidedAt: iso(row.decided_at),
  }
}

const diffRef = (candidateId: string, sessionId: string): SealedRef => ({
  subject: { kind: 'candidate', id: candidateId },
  field: 'coding_diff',
  tier: 'personal',
  scope: sessionId,
})

const NEXT_CHALLENGE_MS = 30_000

const setupRef = (candidateId: string, trialId: string): SealedRef => ({
  subject: { kind: 'candidate', id: candidateId },
  field: 'coding_setup',
  tier: 'personal',
  scope: trialId,
})

const recordingRef = (candidateId: string, sessionId: string, agent = 'main'): SealedRef => ({
  subject: { kind: 'candidate', id: candidateId },
  field: 'coding_recording',
  tier: 'personal',
  scope: agent === 'main' ? sessionId : `${sessionId}:${agent}`,
})

const snapshotRef = (candidateId: string, sessionId: string): SealedRef => ({
  subject: { kind: 'candidate', id: candidateId },
  field: 'coding_snapshot',
  tier: 'personal',
  scope: sessionId,
})

const defenseRef = (candidateId: string, sessionId: string): SealedRef => ({
  subject: { kind: 'candidate', id: candidateId },
  field: 'coding_defense',
  tier: 'personal',
  scope: sessionId,
})

const promptRef = (
  candidateId: string,
  callId: string,
  field: 'coding_prompt' | 'coding_answer',
): SealedRef => ({
  subject: { kind: 'candidate', id: candidateId },
  field,
  tier: 'personal',
  scope: callId,
})

const commentRef = (candidateId: string, sessionId: string, reviewerId: string): SealedRef => ({
  subject: { kind: 'candidate', id: candidateId },
  field: 'coding_review_comment',
  tier: 'personal',
  scope: `${sessionId}:${reviewerId}`,
})

const remarkRef = (candidateId: string, remarkId: string): SealedRef => ({
  subject: { kind: 'candidate', id: candidateId },
  field: 'coding_remark',
  tier: 'personal',
  scope: remarkId,
})

export const withModel = (challenge: Challenge, model: string | null | undefined): Challenge =>
  model ? { ...challenge, model } : challenge

const SESSION_SELECT = `SELECT s.*, a.candidate_id, t.plan->>'locale' AS locale, t.plan->>'model' AS plan_model
  FROM recruiting_coding_sessions s
  JOIN recruiting_trials t ON t.id = s.trial_id
  JOIN recruiting_applications a ON a.id = t.application_id`

const filePaths = (column: 'starter_files' | 'hidden_files') =>
  `(SELECT coalesce(jsonb_agg(jsonb_build_object('path', file->'path') ORDER BY place), '[]')
     FROM jsonb_array_elements(${column}) WITH ORDINALITY AS listed(file, place)) AS ${column}`

export type SessionPatch = Partial<{
  status: SessionStatus
  taskArn: string | null
  sealedTaskArn: string | null
  agentHost: string | null
  submittedAt: Date
  deadlineAt: Date
  error: string | null
  aiCutAt: Date
  extraMinutes: number
  browserReleasedAt: Date
}>

const patchColumns: Record<keyof SessionPatch, string> = {
  status: 'status',
  taskArn: 'task_arn',
  sealedTaskArn: 'sealed_task_arn',
  agentHost: 'agent_host',
  submittedAt: 'submitted_at',
  deadlineAt: 'deadline_at',
  error: 'error',
  aiCutAt: 'ai_cut_at',
  extraMinutes: 'extra_minutes',
  browserReleasedAt: 'browser_released_at',
}

export type InviteSource = {
  applicationId: string
  candidateName: string
  stage: string
  openingTitle: string
  stages: Stage[]
  trialStatus: string | null
  expiresAt: string | null
  started: boolean
  whatsappClosed: boolean
  hasEmail: boolean
}

export class CodingStore {
  readonly activity: CodingActivity
  private readonly remarkReads = new RecentReads()

  constructor(
    private readonly pool: Pool,
    private readonly vault: FieldVault,
  ) {
    this.activity = new CodingActivity(pool)
  }

  async addChallenge(
    input: ChallengeInput,
    options: { status?: ChallengeStatus; referenceFiles?: Challenge['referenceFiles'] } = {},
  ): Promise<Challenge> {
    const { rows } = await this.pool.query<ChallengeRow>(
      `INSERT INTO recruiting_coding_challenges
        (id, title, brief, starter_files, setup_command, hidden_files, checks, rubric, model, duration_minutes, budget_usd, traps,
         status, reference_files, visible_command, area, level, kind)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18) RETURNING *`,
      [
        randomUUID(),
        input.title,
        input.brief,
        JSON.stringify(input.starterFiles),
        input.setupCommand,
        JSON.stringify(input.hiddenFiles),
        JSON.stringify(input.checks),
        input.rubric,
        input.model,
        input.durationMinutes,
        input.budgetUsd,
        JSON.stringify(input.traps),
        options.status ?? 'active',
        JSON.stringify(options.referenceFiles ?? []),
        input.visibleCommand,
        input.area,
        input.level,
        input.kind,
      ],
    )
    return challengeFromRow(rows[0] as ChallengeRow)
  }

  async listChallenges(statuses: ChallengeStatus[] = ['active']): Promise<ListedChallenge[]> {
    const { rows } = await this.pool.query<
      ChallengeRow & { attempts: number; average_passed: number | null }
    >(
      `SELECT id, title, brief, setup_command, visible_command, checks, rubric, model, duration_minutes, budget_usd, traps,
         check_report, check_task_arn, status, area, level, kind, created_at, '[]'::jsonb AS reference_files,
         usage.attempts, usage.average_passed,
         ${filePaths('starter_files')}, ${filePaths('hidden_files')}
       FROM recruiting_coding_challenges c
       LEFT JOIN LATERAL (
         SELECT count(*)::int AS attempts, avg(done.passed)::float8 AS average_passed
         FROM recruiting_coding_sessions s
         LEFT JOIN LATERAL (
           SELECT sum(coalesce((result->'tests'->>'passed')::float8, (result->>'passed')::boolean::int))
                  / nullif(sum(coalesce((result->'tests'->>'total')::int, 1)), 0) AS passed
           FROM jsonb_array_elements(coalesce(s.checks_result, '[]')) result
           WHERE s.status = 'done'
         ) done ON true
         WHERE s.challenge_id = c.id AND NOT s.practice
       ) usage ON true
       WHERE status = ANY($1) ORDER BY created_at, id`,
      [statuses],
    )
    return rows.map((row) => ({
      ...challengeFromRow(row),
      usage: { attempts: row.attempts, averagePassed: row.average_passed },
    }))
  }

  async updateChallenge(id: string, settings: ChallengeSettings, recheck: boolean): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      `UPDATE recruiting_coding_challenges
       SET title = $2, area = $3, level = $4, kind = $5, duration_minutes = $6, budget_usd = $7, model = $8,
         visible_command = $9, checks = $10, check_report = CASE WHEN $11 THEN NULL ELSE check_report END,
         status = CASE WHEN $11 AND status = 'error' THEN 'draft' ELSE status END, updated_at = now()
       WHERE id = $1 AND (status IN ('draft', 'error') OR (status = 'active' AND NOT $11))`,
      [
        id,
        settings.title,
        settings.area,
        settings.level,
        settings.kind,
        settings.durationMinutes,
        settings.budgetUsd,
        settings.model,
        settings.visibleCommand,
        JSON.stringify(settings.checks),
        recheck,
      ],
    )
    return (rowCount ?? 0) > 0
  }

  async firstActiveChallenge(): Promise<Challenge | undefined> {
    const { rows } = await this.pool.query<ChallengeRow>(
      "SELECT * FROM recruiting_coding_challenges WHERE status = 'active' ORDER BY created_at, id LIMIT 1",
    )
    return rows[0] ? challengeFromRow(rows[0]) : undefined
  }

  async challenge(id: string): Promise<Challenge | undefined> {
    const { rows } = await this.pool.query<ChallengeRow>(
      'SELECT * FROM recruiting_coding_challenges WHERE id = $1',
      [id],
    )
    return rows[0] ? challengeFromRow(rows[0]) : undefined
  }

  async setChallengeStatus(
    id: string,
    status: ChallengeStatus,
    from: ChallengeStatus[] = ['draft', 'checking', 'error', 'active', 'archived'],
  ): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      'UPDATE recruiting_coding_challenges SET status = $2, updated_at = now() WHERE id = $1 AND status = ANY($3)',
      [id, status, from],
    )
    return (rowCount ?? 0) > 0
  }

  async startChallengeCheck(id: string, taskArn: string | null): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      `UPDATE recruiting_coding_challenges
       SET status = 'checking', check_task_arn = $2, check_report = NULL, checked_at = now(), updated_at = now()
       WHERE id = $1 AND status IN ('draft', 'error', 'checking')`,
      [id, taskArn],
    )
    return (rowCount ?? 0) > 0
  }

  async finishChallengeCheck(id: string, report: ChallengeCheckReport): Promise<boolean> {
    const ok = canPublish(report.items)
    const { rowCount } = await this.pool.query(
      `UPDATE recruiting_coding_challenges
       SET status = $2, check_report = $3, check_task_arn = NULL, updated_at = now()
       WHERE id = $1 AND status = 'checking'`,
      [id, ok ? 'draft' : 'error', JSON.stringify(report)],
    )
    return (rowCount ?? 0) > 0
  }

  async checkingChallenges(): Promise<(Challenge & { checkStartedAt: string })[]> {
    const { rows } = await this.pool.query<ChallengeRow & { checked_at: Date }>(
      "SELECT * FROM recruiting_coding_challenges WHERE status = 'checking' ORDER BY checked_at, id",
    )
    return rows.map((row) => ({ ...challengeFromRow(row), checkStartedAt: row.checked_at.toISOString() }))
  }

  async openSession(input: {
    trialId: string
    challengeId: string | null
    keyHash: string
    budgetUsd: number
    startedAt: Date
    deadlineAt: Date
    position?: number
    extraMinutes?: number
    practice?: boolean
    browserKeyHash?: string | null
  }): Promise<CodingSession | undefined> {
    const id = randomUUID()
    const { rowCount } = await this.pool.query(
      `INSERT INTO recruiting_coding_sessions
        (id, trial_id, challenge_id, status, gateway_key_hash, budget_usd, started_at, deadline_at, position, extra_minutes,
         practice, browser_key_hash)
       VALUES ($1, $2, $3, 'starting', $4, $5, $6, $7, $8, $9, $10, $11)
       ON CONFLICT DO NOTHING`,
      [
        id,
        input.trialId,
        input.challengeId,
        input.keyHash,
        input.budgetUsd,
        input.startedAt,
        input.deadlineAt,
        input.position ?? 0,
        input.extraMinutes ?? 0,
        input.practice ?? false,
        input.browserKeyHash ?? null,
      ],
    )
    if (!rowCount) return undefined
    return this.session(id)
  }

  async session(id: string): Promise<CodingSession | undefined> {
    const { rows } = await this.pool.query<SessionRow>(`${SESSION_SELECT} WHERE s.id = $1`, [id])
    return rows[0] ? sessionFromRow(rows[0]) : undefined
  }

  async interviews(sessionId: string, personId: string): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      `SELECT 1 FROM recruiting_coding_sessions s
       JOIN recruiting_trials t ON t.id = s.trial_id
       JOIN recruiting_interviews i ON i.application_id = t.application_id AND i.status = 'scheduled'
       WHERE s.id = $1 AND NOT s.practice AND s.status IN ('starting', 'running', 'grading')
         AND $2 = ANY (i.interviewer_ids)
       LIMIT 1`,
      [sessionId, personId],
    )
    return Boolean(rowCount)
  }

  async interviewersOf(trialId: string): Promise<string[]> {
    const { rows } = await this.pool.query<{ person_id: string }>(
      `SELECT DISTINCT unnest(i.interviewer_ids) AS person_id FROM recruiting_trials t
       JOIN recruiting_interviews i ON i.application_id = t.application_id AND i.status = 'scheduled'
       WHERE t.id = $1`,
      [trialId],
    )
    return rows.map((row) => row.person_id)
  }

  async sessionByKeyHash(keyHash: string): Promise<CodingSession | undefined> {
    const { rows } = await this.pool.query<SessionRow>(`${SESSION_SELECT} WHERE s.gateway_key_hash = $1`, [
      keyHash,
    ])
    return rows[0] ? sessionFromRow(rows[0]) : undefined
  }

  async sessionsOfTrial(trialId: string): Promise<CodingSession[]> {
    const { rows } = await this.pool.query<SessionRow>(
      `${SESSION_SELECT} WHERE s.trial_id = $1 AND NOT s.practice ORDER BY s.started_at, s.position, s.id`,
      [trialId],
    )
    return rows.map(sessionFromRow)
  }

  async practiceOf(trialId: string): Promise<CodingSession | undefined> {
    const { rows } = await this.pool.query<SessionRow>(
      `${SESSION_SELECT} WHERE s.trial_id = $1 AND s.practice ORDER BY s.started_at DESC, s.id LIMIT 1`,
      [trialId],
    )
    return rows[0] ? sessionFromRow(rows[0]) : undefined
  }

  async challengeOf(
    session: Pick<CodingSession, 'challengeId' | 'locale' | 'model'>,
  ): Promise<Challenge | undefined> {
    const challenge = session.challengeId
      ? await this.challenge(session.challengeId)
      : freePractice(session.locale)
    return challenge && withModel(challenge, session.model)
  }

  async trialOf(
    applicationId: string,
  ): Promise<(Pick<TrialSession, 'id' | 'status' | 'plan'> & { started: boolean }) | undefined> {
    const { rows } = await this.pool.query<
      Pick<TrialSession, 'id' | 'status' | 'plan'> & { started: boolean }
    >(
      `SELECT t.id, t.status, t.plan,
        EXISTS (SELECT 1 FROM recruiting_coding_sessions s WHERE s.trial_id = t.id AND NOT s.practice) AS started
       FROM recruiting_trials t WHERE t.application_id = $1 AND t.kind = 'coding' AND t.external_id LIKE 'coding:%'
       ORDER BY t.invited_at DESC, t.id LIMIT 1`,
      [applicationId],
    )
    return rows[0]
  }

  async recentPlans(): Promise<{ id: string; openingTitle: string; plan: TrialSession['plan'] }[]> {
    const { rows } = await this.pool.query<{ id: string; openingTitle: string; plan: TrialSession['plan'] }>(
      `SELECT t.id, o.title AS "openingTitle", t.plan
       FROM recruiting_trials t
       JOIN recruiting_applications a ON a.id = t.application_id
       JOIN recruiting_openings o ON o.id = a.opening_id
       WHERE t.kind = 'coding' AND t.plan ? 'challengeIds'
       ORDER BY t.updated_at DESC, t.id LIMIT 60`,
    )
    return rows
  }

  async inviteSources(now: Date): Promise<InviteSource[]> {
    const { rows } = await this.pool.query<Omit<InviteSource, 'expiresAt'> & { expiresAt: Date | null }>(
      `SELECT a.id AS "applicationId", coalesce(a.contact_name, c.name) AS "candidateName", a.stage,
              o.title AS "openingTitle", o.stages, t.status AS "trialStatus", t.expires_at AS "expiresAt",
              EXISTS (SELECT 1 FROM recruiting_coding_sessions s WHERE s.trial_id = t.id AND NOT s.practice) AS started,
              c.email IS NOT NULL AS "hasEmail",
              coalesce(a.contact_phone, c.phone) IS NOT NULL AND NOT EXISTS (
                SELECT 1 FROM recruiting_messages m
                WHERE m.application_id = a.id AND m.channel = 'whatsapp' AND m.direction = 'inbound'
                  AND m.sent_at > $1::timestamptz - interval '24 hours') AS "whatsappClosed"
       FROM recruiting_applications a
       JOIN recruiting_candidates c ON c.id = a.candidate_id
       JOIN recruiting_openings o ON o.id = a.opening_id
       LEFT JOIN recruiting_trials t ON t.application_id = a.id AND t.stage = a.stage AND t.kind = 'coding'
       WHERE a.status = 'active' AND o.status = 'open' AND o.stages @> '[{"trial": "coding"}]'
       ORDER BY o.title, 2, a.id LIMIT 2000`,
      [now],
    )
    return rows.map((row) => ({ ...row, expiresAt: row.expiresAt?.toISOString() ?? null }))
  }

  boardSources(): Promise<BoardSource[]> {
    return readBoardSources(this.pool)
  }

  async challengeFacts(): Promise<Map<string, { title: string; minutes: number; budgetUsd: number }>> {
    const { rows } = await this.pool.query<{
      id: string
      title: string
      duration_minutes: number
      budget_usd: string
    }>('SELECT id, title, duration_minutes, budget_usd FROM recruiting_coding_challenges')
    return new Map(
      rows.map((row) => [
        row.id,
        { title: row.title, minutes: row.duration_minutes, budgetUsd: Number(row.budget_usd) },
      ]),
    )
  }

  async spentThisMonth(now: Date): Promise<number> {
    const { rows } = await this.pool.query<{ spent: string }>(
      `SELECT COALESCE(SUM(cost_usd), 0) AS spent FROM recruiting_coding_ai_calls
       WHERE created_at >= date_trunc('month', $1::timestamptz, 'America/Sao_Paulo')`,
      [now],
    )
    return Number(rows[0]?.spent ?? 0)
  }

  async lastAiCall(): Promise<{ at: string; ok: boolean } | null> {
    const { rows } = await this.pool.query<{ created_at: Date; status: number }>(
      'SELECT created_at, status FROM recruiting_coding_ai_calls ORDER BY created_at DESC LIMIT 1',
    )
    return rows[0] ? { at: rows[0].created_at.toISOString(), ok: rows[0].status < 400 } : null
  }

  async prepKit(): Promise<PrepKit> {
    const { rows } = await this.pool.query<{ kit: PrepKit }>(
      "SELECT kit FROM recruiting_prep_kits WHERE id = 'default'",
    )
    return rows[0] ? prepKitSchema.parse(rows[0].kit) : DEFAULT_PREP_KIT
  }

  async savePrepKit(kit: PrepKit, personId: string): Promise<PrepKit> {
    await this.pool.query(
      `INSERT INTO recruiting_prep_kits (id, kit, updated_by) VALUES ('default', $1, $2)
       ON CONFLICT (id) DO UPDATE SET kit = EXCLUDED.kit, updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [JSON.stringify(kit), personId],
    )
    return kit
  }

  async readSetup(
    reader: Reader,
    trial: { id: string; candidateId: string },
  ): Promise<{ setup: CandidateSetup; installed: SetupInstall | null }> {
    const { rows } = await this.pool.query<{ setup: string; installed: unknown }>(
      'SELECT setup, installed FROM recruiting_coding_setups WHERE trial_id = $1',
      [trial.id],
    )
    if (!rows[0]) return { setup: EMPTY_SETUP, installed: null }
    const text = await this.vault.readOne(reader, {
      ...setupRef(trial.candidateId, trial.id),
      sealed: rows[0].setup,
    })
    return {
      setup: text ? setupSchema.parse(JSON.parse(text)) : EMPTY_SETUP,
      installed: rows[0].installed ? setupInstallSchema.parse(rows[0].installed) : null,
    }
  }

  async changeSetup(
    reader: Reader,
    trial: { id: string; candidateId: string },
    change: (setup: CandidateSetup) => CandidateSetup,
  ): Promise<CandidateSetup> {
    const ref = setupRef(trial.candidateId, trial.id)
    const client = await this.pool.connect()
    try {
      await client.query('BEGIN')
      await client.query(
        `INSERT INTO recruiting_coding_setups (trial_id, setup) VALUES ($1, $2)
         ON CONFLICT (trial_id) DO NOTHING`,
        [trial.id, await this.vault.seal(ref, JSON.stringify(EMPTY_SETUP))],
      )
      const { rows } = await client.query<{ setup: string }>(
        'SELECT setup FROM recruiting_coding_setups WHERE trial_id = $1 FOR UPDATE',
        [trial.id],
      )
      const text = await this.vault.readOne(reader, { ...ref, sealed: rows[0]?.setup ?? null })
      const next = change(text ? setupSchema.parse(JSON.parse(text)) : EMPTY_SETUP)
      await client.query(
        'UPDATE recruiting_coding_setups SET setup = $2, has_keys = $3, updated_at = now() WHERE trial_id = $1',
        [trial.id, await this.vault.seal(ref, JSON.stringify(next)), hasRemote(next.mcpServers)],
      )
      await client.query('COMMIT')
      return next
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }
  }

  async clearKeys(reader: Reader, now: Date): Promise<void> {
    const { rows } = await this.pool.query<{ id: string; candidateId: string }>(
      `SELECT t.id, a.candidate_id AS "candidateId"
       FROM recruiting_coding_setups u
       JOIN recruiting_trials t ON t.id = u.trial_id
       JOIN recruiting_applications a ON a.id = t.application_id
       WHERE u.has_keys
         AND NOT EXISTS (
           SELECT 1 FROM recruiting_coding_sessions s
           WHERE s.trial_id = t.id AND s.status IN ('starting', 'running')
         )
         AND (
           t.status <> 'invited' OR t.expires_at <= $1
           OR (
             EXISTS (SELECT 1 FROM recruiting_coding_sessions s WHERE s.trial_id = t.id AND NOT s.practice)
             AND NOT EXISTS (
               SELECT 1 FROM recruiting_coding_sessions s
               WHERE s.trial_id = t.id AND NOT s.practice
                 AND ((s.status = 'failed' AND s.deadline_at > $1) OR s.submitted_at > $2)
             )
           )
         )`,
      [now, new Date(now.getTime() - NEXT_CHALLENGE_MS)],
    )
    for (const { id, candidateId } of rows) {
      const ref = setupRef(candidateId, id)
      const { rows: found } = await this.pool.query<{ setup: string }>(
        'SELECT setup FROM recruiting_coding_setups WHERE trial_id = $1',
        [id],
      )
      const text = await this.vault.readOne(reader, { ...ref, sealed: found[0]?.setup ?? null })
      const setup = text ? setupSchema.parse(JSON.parse(text)) : EMPTY_SETUP
      await this.pool.query(
        'UPDATE recruiting_coding_setups SET setup = $2, has_keys = false WHERE trial_id = $1',
        [
          id,
          await this.vault.seal(ref, JSON.stringify({ ...setup, mcpServers: withoutKeys(setup.mcpServers) })),
        ],
      )
    }
  }

  async setupInstall(trialId: string): Promise<SetupInstall | null> {
    const { rows } = await this.pool.query<{ installed: unknown }>(
      'SELECT installed FROM recruiting_coding_setups WHERE trial_id = $1',
      [trialId],
    )
    return rows[0]?.installed ? setupInstallSchema.parse(rows[0].installed) : null
  }

  async recordInstall(trialId: string, installed: SetupInstall | null): Promise<void> {
    await this.pool.query('UPDATE recruiting_coding_setups SET installed = $2 WHERE trial_id = $1', [
      trialId,
      installed ? JSON.stringify(installed) : null,
    ])
  }

  async prepProgress(trialId: string): Promise<PrepProgress | null> {
    const { rows } = await this.pool.query<{
      sections_read: string[]
      steps_done: string[]
      opened_at: Date
      seen_at: Date
    }>(
      'SELECT sections_read, steps_done, opened_at, seen_at FROM recruiting_coding_prep_progress WHERE trial_id = $1',
      [trialId],
    )
    const row = rows[0]
    return row
      ? {
          sectionsRead: row.sections_read,
          stepsDone: row.steps_done,
          openedAt: row.opened_at.toISOString(),
          seenAt: row.seen_at.toISOString(),
        }
      : null
  }

  async seePrep(trialId: string, now: Date): Promise<void> {
    await this.pool.query(
      `INSERT INTO recruiting_coding_prep_progress AS p (trial_id, opened_at, seen_at) VALUES ($1, $2, $2)
       ON CONFLICT (trial_id) DO UPDATE SET seen_at = EXCLUDED.seen_at
       WHERE p.seen_at < EXCLUDED.seen_at - interval '1 minute'`,
      [trialId, now],
    )
  }

  async markPrepSection(trialId: string, section: string, read: boolean, now: Date): Promise<string[]> {
    const { rows } = await this.pool.query<{ sections_read: string[] }>(
      `INSERT INTO recruiting_coding_prep_progress AS p (trial_id, sections_read, opened_at, seen_at)
       VALUES ($1, CASE WHEN $3 THEN ARRAY[$2::text] ELSE '{}' END, $4, $4)
       ON CONFLICT (trial_id) DO UPDATE SET
         sections_read = array_remove(p.sections_read, $2::text) || EXCLUDED.sections_read,
         seen_at = EXCLUDED.seen_at
       RETURNING sections_read`,
      [trialId, section, read, now],
    )
    return rows[0]?.sections_read ?? []
  }

  async markPrepStep(trialId: string, mark: string, replaces: string | null, now: Date): Promise<string[]> {
    const { rows } = await this.pool.query<{ steps_done: string[] }>(
      `INSERT INTO recruiting_coding_prep_progress AS p (trial_id, steps_done, opened_at, seen_at)
       VALUES ($1, ARRAY[$2::text], $4, $4)
       ON CONFLICT (trial_id) DO UPDATE SET
         steps_done = array_remove(array_remove(p.steps_done, $2::text), $3::text) || EXCLUDED.steps_done,
         seen_at = EXCLUDED.seen_at
       RETURNING steps_done`,
      [trialId, mark, replaces, now],
    )
    return rows[0]?.steps_done ?? []
  }

  async activeSessions(): Promise<CodingSession[]> {
    const { rows } = await this.pool.query<SessionRow>(
      `${SESSION_SELECT} WHERE s.status IN ('starting', 'running', 'grading') ORDER BY s.deadline_at`,
    )
    return rows.map(sessionFromRow)
  }

  async update(id: string, from: SessionStatus[], patch: SessionPatch): Promise<boolean> {
    const entries = Object.entries(patch) as [keyof SessionPatch, unknown][]
    const sets = entries.map(([key], index) => `${patchColumns[key]} = $${index + 3}`)
    const { rowCount } = await this.pool.query(
      `UPDATE recruiting_coding_sessions SET ${[...sets, 'updated_at = now()'].join(', ')}
       WHERE id = $1 AND status = ANY($2)`,
      [id, from, ...entries.map(([, value]) => value)],
    )
    return (rowCount ?? 0) > 0
  }

  async claimBrowser(id: string, hash: string): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      `UPDATE recruiting_coding_sessions
       SET browser_key_hash = $2, browser_released_at = NULL, updated_at = now()
       WHERE id = $1 AND status IN ('starting', 'running')
         AND (browser_key_hash IS NULL OR (browser_released_at IS NOT NULL AND browser_key_hash <> $2))`,
      [id, hash],
    )
    return Boolean(rowCount)
  }

  async finish(
    session: CodingSession,
    result: {
      status: 'done' | 'failed'
      diff: string | null
      checksResult: CheckResult[] | null
      evaluation: Evaluation | null
      score: number | null
      error: string | null
    },
  ): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      `UPDATE recruiting_coding_sessions
       SET status = $2, diff = $3, checks_result = $4, evaluation = $5, score = $6, error = $7,
           finished_at = now(), updated_at = now()
       WHERE id = $1 AND status IN ('starting', 'running', 'grading')`,
      [
        session.id,
        result.status,
        result.diff === null
          ? null
          : await this.vault.seal(diffRef(session.candidateId, session.id), result.diff),
        result.checksResult ? JSON.stringify(result.checksResult) : null,
        result.evaluation ? JSON.stringify(result.evaluation) : null,
        result.score,
        result.error,
      ],
    )
    await this.pool.query('DELETE FROM recruiting_coding_snapshots WHERE session_id = $1', [session.id])
    return (rowCount ?? 0) > 0
  }

  async claimRestart(session: CodingSession, input: { keyHash: string; at: Date }): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      `UPDATE recruiting_coding_sessions
       SET status = CASE status WHEN 'running' THEN 'starting' ELSE status END,
           task_arn = NULL, agent_host = NULL, gateway_key_hash = $3, restarted_at = $4, updated_at = now()
       WHERE id = $1 AND task_arn = $2 AND status IN ('running', 'grading')`,
      [session.id, session.taskArn, input.keyHash, input.at],
    )
    return (rowCount ?? 0) > 0
  }

  async saveSnapshot(session: CodingSession, snapshot: Uint8Array, at: Date): Promise<void> {
    const sealed = await this.vault.seal(
      snapshotRef(session.candidateId, session.id),
      Buffer.from(snapshot).toString('base64'),
    )
    await this.pool.query(
      `INSERT INTO recruiting_coding_snapshots (session_id, snapshot, taken_at)
       SELECT id, $3, $4 FROM recruiting_coding_sessions
       WHERE id = $1 AND task_arn = $2 AND status IN ('running', 'grading')
       ON CONFLICT (session_id) DO UPDATE SET snapshot = EXCLUDED.snapshot, taken_at = EXCLUDED.taken_at`,
      [session.id, session.taskArn, sealed, at],
    )
  }

  async readSnapshot(reader: Reader, session: CodingSession): Promise<Uint8Array | null> {
    const { rows } = await this.pool.query<{ snapshot: string }>(
      'SELECT snapshot FROM recruiting_coding_snapshots WHERE session_id = $1',
      [session.id],
    )
    if (!rows[0]) return null
    const opened = await this.vault.readOne(reader, {
      ...snapshotRef(session.candidateId, session.id),
      sealed: rows[0].snapshot,
    })
    return opened ? Buffer.from(opened, 'base64') : null
  }

  async saveChecks(
    session: CodingSession,
    result: { diff: string; checksResult: CheckResult[]; recording: string | null },
  ): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      `UPDATE recruiting_coding_sessions SET diff = $2, checks_result = $3, updated_at = now()
       WHERE id = $1 AND status = 'grading'`,
      [
        session.id,
        await this.vault.seal(diffRef(session.candidateId, session.id), result.diff),
        JSON.stringify(result.checksResult),
      ],
    )
    if (rowCount && result.recording) {
      await this.pool.query(
        `INSERT INTO recruiting_coding_recordings (session_id, recording) VALUES ($1, $2)
         ON CONFLICT (session_id) DO UPDATE SET recording = EXCLUDED.recording`,
        [session.id, await this.vault.seal(recordingRef(session.candidateId, session.id), result.recording)],
      )
    }
    return (rowCount ?? 0) > 0
  }

  async addEvent(
    sessionId: string,
    kind: CodingEventKind,
    actorId: string | null,
    data: Record<string, unknown> = {},
  ): Promise<void> {
    await this.pool.query(
      'INSERT INTO recruiting_coding_events (id, session_id, kind, actor_id, data) VALUES ($1, $2, $3, $4, $5)',
      [randomUUID(), sessionId, kind, actorId, JSON.stringify(data)],
    )
  }

  async events(sessionId: string): Promise<CodingEvent[]> {
    const { rows } = await this.pool.query<{
      id: string
      kind: CodingEventKind
      actor_id: string | null
      data: Record<string, unknown>
      created_at: Date
    }>('SELECT * FROM recruiting_coding_events WHERE session_id = $1 ORDER BY created_at, id', [sessionId])
    return rows.map((row) => ({
      id: row.id,
      kind: row.kind,
      actorId: row.actor_id,
      data: row.data,
      createdAt: row.created_at.toISOString(),
    }))
  }

  async addRemark(
    session: Pick<CodingSession, 'id' | 'candidateId'>,
    input: { kind: RemarkKind; authorId: string; atSeconds: number; text: string },
  ): Promise<void> {
    const id = randomUUID()
    await this.pool.query(
      `INSERT INTO recruiting_coding_remarks (id, session_id, kind, author_id, at_seconds, body)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        id,
        session.id,
        input.kind,
        input.authorId,
        input.atSeconds,
        await this.vault.seal(remarkRef(session.candidateId, id), input.text),
      ],
    )
  }

  async remarks(
    reader: Reader,
    session: Pick<CodingSession, 'id' | 'candidateId'>,
    kinds: RemarkKind[],
  ): Promise<CodingRemark[]> {
    const { rows } = await this.pool.query<{
      id: string
      kind: RemarkKind
      author_id: string
      at_seconds: number
      body: string
      created_at: Date
    }>(
      `SELECT * FROM recruiting_coding_remarks WHERE session_id = $1 AND kind = ANY($2)
       ORDER BY at_seconds, created_at, id`,
      [session.id, kinds],
    )
    const texts = await this.vault.read(
      reader,
      rows.map((row) => ({ ...remarkRef(session.candidateId, row.id), sealed: row.body })),
      this.remarkReads,
    )
    return rows.map((row, index) => ({
      id: row.id,
      kind: row.kind,
      authorId: row.author_id,
      atSeconds: row.at_seconds,
      text: texts[index] ?? '',
      createdAt: row.created_at.toISOString(),
    }))
  }

  async saveReview(session: CodingSession, reviewerId: string, input: ReviewInput): Promise<void> {
    await this.pool.query(
      `INSERT INTO recruiting_coding_reviews (id, session_id, reviewer_id, criteria, traps, comment)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (session_id, reviewer_id) DO UPDATE
       SET criteria = EXCLUDED.criteria, traps = EXCLUDED.traps, comment = EXCLUDED.comment, updated_at = now()`,
      [
        randomUUID(),
        session.id,
        reviewerId,
        JSON.stringify(input.criteria),
        JSON.stringify(input.traps),
        await this.vault.sealNullable(commentRef(session.candidateId, session.id, reviewerId), input.comment),
      ],
    )
  }

  async reviews(reader: Reader, session: CodingSession): Promise<CodingReview[]> {
    const { rows } = await this.pool.query<{
      reviewer_id: string
      criteria: ReviewInput['criteria']
      traps: ReviewInput['traps']
      comment: string | null
      created_at: Date
      updated_at: Date
    }>('SELECT * FROM recruiting_coding_reviews WHERE session_id = $1 ORDER BY created_at, id', [session.id])
    return Promise.all(
      rows.map(async (row) => ({
        reviewerId: row.reviewer_id,
        criteria: row.criteria,
        traps: row.traps,
        comment: row.comment
          ? await this.vault.readOne(reader, {
              ...commentRef(session.candidateId, session.id, row.reviewer_id),
              sealed: row.comment,
            })
          : null,
        createdAt: row.created_at.toISOString(),
        updatedAt: row.updated_at.toISOString(),
      })),
    )
  }

  async claimDecision(sessionId: string, decision: CodingDecision, personId: string): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      `UPDATE recruiting_coding_sessions
       SET decision = $2, decided_by = $3, decided_at = now(), updated_at = now()
       WHERE id = $1 AND status = 'done' AND (decision IS NULL OR decision = 'talk')`,
      [sessionId, decision, personId],
    )
    return (rowCount ?? 0) > 0
  }

  async readRecording(reader: Reader, session: CodingSession): Promise<string | null> {
    const { rows } = await this.pool.query<{ recording: string | null }>(
      'SELECT recording FROM recruiting_coding_recordings WHERE session_id = $1',
      [session.id],
    )
    if (!rows[0]?.recording) return null
    return this.vault.readOne(reader, {
      ...recordingRef(session.candidateId, session.id),
      sealed: rows[0].recording,
    })
  }

  async agents(sessionId: string): Promise<CandidateAgent[]> {
    const { rows } = await this.pool.query<{
      key: string
      name: string
      has_recording: boolean
      created_at: Date
      merged_at: Date | null
      closed_at: Date | null
      changes: AgentChanges | null
    }>(
      `SELECT key, name, recording IS NOT NULL AS has_recording, created_at, merged_at, closed_at, changes
       FROM recruiting_coding_agents WHERE session_id = $1 ORDER BY created_at, key`,
      [sessionId],
    )
    return rows.map((row) => ({
      key: row.key,
      name: row.name,
      createdAt: row.created_at.toISOString(),
      mergedAt: iso(row.merged_at),
      closedAt: iso(row.closed_at),
      hasRecording: row.has_recording,
      changes: row.changes,
    }))
  }

  async addAgent(sessionId: string, key: string, name: string): Promise<CandidateAgent> {
    const createdAt = new Date()
    await this.pool.query(
      'INSERT INTO recruiting_coding_agents (session_id, key, name, created_at) VALUES ($1, $2, $3, $4)',
      [sessionId, key, name, createdAt],
    )
    return {
      key,
      name,
      createdAt: createdAt.toISOString(),
      mergedAt: null,
      closedAt: null,
      hasRecording: false,
      changes: null,
    }
  }

  async updateAgent(
    sessionId: string,
    key: string,
    change: { name?: string; mergedAt?: Date; closedAt?: Date; changes?: AgentChanges },
  ): Promise<void> {
    await this.pool.query(
      `UPDATE recruiting_coding_agents
       SET name = COALESCE($3, name), merged_at = COALESCE($4, merged_at), closed_at = COALESCE($5, closed_at),
         changes = COALESCE($6, changes)
       WHERE session_id = $1 AND key = $2`,
      [
        sessionId,
        key,
        change.name ?? null,
        change.mergedAt ?? null,
        change.closedAt ?? null,
        change.changes ? JSON.stringify(change.changes) : null,
      ],
    )
  }

  async saveAgentRecording(session: CodingSession, key: string, recording: string): Promise<void> {
    await this.pool.query(
      'UPDATE recruiting_coding_agents SET recording = $3 WHERE session_id = $1 AND key = $2',
      [session.id, key, await this.vault.seal(recordingRef(session.candidateId, session.id, key), recording)],
    )
  }

  async readAgentRecording(reader: Reader, session: CodingSession, key: string): Promise<string | null> {
    const { rows } = await this.pool.query<{ recording: string | null }>(
      'SELECT recording FROM recruiting_coding_agents WHERE session_id = $1 AND key = $2',
      [session.id, key],
    )
    if (!rows[0]?.recording) return null
    return this.vault.readOne(reader, {
      ...recordingRef(session.candidateId, session.id, key),
      sealed: rows[0].recording,
    })
  }

  async lastAiCalls(sessionId: string): Promise<Map<string, number>> {
    const { rows } = await this.pool.query<{ agent_key: string; at: Date }>(
      `SELECT agent_key, max(created_at) AS at FROM recruiting_coding_ai_calls
       WHERE session_id = $1 GROUP BY agent_key`,
      [sessionId],
    )
    return new Map(rows.map((row) => [row.agent_key, row.at.getTime()]))
  }

  async hasRecording(sessionId: string): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      'SELECT 1 FROM recruiting_coding_recordings WHERE session_id = $1',
      [sessionId],
    )
    return (rowCount ?? 0) > 0
  }

  async restoreDecision(session: CodingSession): Promise<void> {
    await this.pool.query(
      `UPDATE recruiting_coding_sessions SET decision = $2, decided_by = $3, decided_at = $4, updated_at = now()
       WHERE id = $1`,
      [session.id, session.decision, session.decidedBy, session.decidedAt],
    )
  }

  async countEvents(sessionId: string, kind: CodingEventKind): Promise<number> {
    const { rows } = await this.pool.query<{ total: number }>(
      'SELECT count(*)::int AS total FROM recruiting_coding_events WHERE session_id = $1 AND kind = $2',
      [sessionId, kind],
    )
    return rows[0]?.total ?? 0
  }

  async saveDefense(session: CodingSession, defense: Defense): Promise<void> {
    await this.pool.query(
      'UPDATE recruiting_coding_sessions SET defense = $2, updated_at = now() WHERE id = $1',
      [
        session.id,
        await this.vault.seal(defenseRef(session.candidateId, session.id), JSON.stringify(defense)),
      ],
    )
  }

  async readDefense(reader: Reader, session: CodingSession): Promise<Defense | null> {
    const { rows } = await this.pool.query<{ defense: string | null }>(
      'SELECT defense FROM recruiting_coding_sessions WHERE id = $1',
      [session.id],
    )
    if (!rows[0]?.defense) return null
    const text = await this.vault.readOne(reader, {
      ...defenseRef(session.candidateId, session.id),
      sealed: rows[0].defense,
    })
    return text ? (JSON.parse(text) as Defense) : null
  }

  async readDiff(reader: Reader, session: CodingSession): Promise<string | null> {
    const { rows } = await this.pool.query<{ diff: string | null }>(
      'SELECT diff FROM recruiting_coding_sessions WHERE id = $1',
      [session.id],
    )
    if (!rows[0]?.diff) return null
    return this.vault.readOne(reader, { ...diffRef(session.candidateId, session.id), sealed: rows[0].diff })
  }

  async logAiCall(session: Pick<CodingSession, 'id' | 'candidateId'>, input: AiCallInput): Promise<void> {
    const id = randomUUID()
    const client = await this.pool.connect()
    try {
      await client.query('BEGIN')
      await client.query(
        `INSERT INTO recruiting_coding_ai_calls
          (id, session_id, model, prompt, response, tools, input_tokens, output_tokens, cost_usd, status,
           agent_key)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [
          id,
          session.id,
          input.model,
          await this.vault.sealNullable(promptRef(session.candidateId, id, 'coding_prompt'), input.prompt),
          await this.vault.sealNullable(promptRef(session.candidateId, id, 'coding_answer'), input.response),
          JSON.stringify(input.tools),
          input.inputTokens,
          input.outputTokens,
          input.costUsd,
          input.status,
          input.agent,
        ],
      )
      if (input.costUsd > 0) {
        await client.query(
          'UPDATE recruiting_coding_sessions SET spent_usd = spent_usd + $2, updated_at = now() WHERE id = $1',
          [session.id, input.costUsd],
        )
      }
      await client.query('COMMIT')
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }
  }

  async aiCalls(reader: Reader, session: Pick<CodingSession, 'id' | 'candidateId'>): Promise<AiCall[]> {
    const { rows } = await this.pool.query<{
      id: string
      model: string
      prompt: string | null
      response: string | null
      tools: string[]
      input_tokens: number
      output_tokens: number
      cost_usd: string
      status: number
      agent_key: string
      created_at: Date
    }>('SELECT * FROM recruiting_coding_ai_calls WHERE session_id = $1 ORDER BY created_at, id', [session.id])
    const texts = await this.vault.read(
      reader,
      rows.flatMap((row) => [
        { ...promptRef(session.candidateId, row.id, 'coding_prompt'), sealed: row.prompt },
        { ...promptRef(session.candidateId, row.id, 'coding_answer'), sealed: row.response },
      ]),
    )
    return rows.map((row, index) => ({
      id: row.id,
      model: row.model,
      prompt: texts[index * 2] ?? null,
      response: texts[index * 2 + 1] ?? null,
      tools: row.tools,
      inputTokens: row.input_tokens,
      outputTokens: row.output_tokens,
      costUsd: Number(row.cost_usd),
      status: row.status,
      agent: row.agent_key,
      createdAt: row.created_at.toISOString(),
    }))
  }
}
