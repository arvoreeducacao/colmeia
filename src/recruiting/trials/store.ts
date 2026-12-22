import { randomUUID } from 'node:crypto'
import type { Pool } from '../../db/pool.js'
import type { Reader } from '../../security/audit.js'
import type { FieldVault, SealedRef } from '../../security/vault.js'
import type { Coaching, Scenario, ScenarioInput } from './call-prompts.js'
import type { Exercise, ExerciseCase, ExerciseInput } from './exercise-rules.js'

export type TrialPlan = {
  scenarioIds?: string[]
  exerciseId?: string | null
  challengeId?: string
  challengeIds?: string[]
  minutes?: number
  locale?: 'pt' | 'en'
  scheduledAt?: string | null
  format?: 'live' | 'home'
  model?: string | null
  budgetUsd?: number | null
  pitch?: string | null
}

export type TrialSession = {
  id: string
  applicationId: string
  candidateId: string
  candidateName: string
  openingId: string
  openingTitle: string
  stage: string
  kind: string
  status: string
  expiresAt: string
  invitedAt: string
  consentAt: string | null
  plan: TrialPlan
}

export type CallStatus = 'running' | 'grading' | 'done' | 'failed'

export type TrialCall = {
  id: string
  trialId: string
  step: number
  scenarioId: string
  status: CallStatus
  conversationId: string | null
  coaching: Coaching | null
  score: number | null
  durationSeconds: number | null
  error: string | null
  startedAt: string
  firstTurnAt: string | null
  lastTurnAt: string | null
  finishedAt: string | null
}

type ScenarioRow = {
  id: string
  title: string
  kind: Scenario['kind']
  difficulty: Scenario['difficulty']
  persona_name: string
  persona_role: string
  school_name: string
  persona: Scenario['persona']
  briefing: string[]
  objective: string
  scorecard: string[]
  eval_prompt: string | null
  voice_id: string | null
  estimated_minutes: number
  status: Scenario['status']
}

const scenarioFromRow = (row: ScenarioRow): Scenario => ({
  id: row.id,
  title: row.title,
  kind: row.kind,
  difficulty: row.difficulty,
  personaName: row.persona_name,
  personaRole: row.persona_role,
  schoolName: row.school_name,
  persona: row.persona,
  briefing: row.briefing,
  objective: row.objective,
  scorecard: row.scorecard,
  evalPrompt: row.eval_prompt,
  voiceId: row.voice_id,
  estimatedMinutes: row.estimated_minutes,
  status: row.status,
})

type CallRow = {
  id: string
  trial_id: string
  step: number
  scenario_id: string
  status: CallStatus
  conversation_id: string | null
  coaching: Coaching | null
  score: string | null
  duration_seconds: number | null
  error: string | null
  started_at: Date
  first_turn_at: Date | null
  last_turn_at: Date | null
  finished_at: Date | null
}

const iso = (value: Date | null) => (value ? value.toISOString() : null)

const callFromRow = (row: CallRow): TrialCall => ({
  id: row.id,
  trialId: row.trial_id,
  step: row.step,
  scenarioId: row.scenario_id,
  status: row.status,
  conversationId: row.conversation_id,
  coaching: row.coaching,
  score: row.score === null ? null : Number(row.score),
  durationSeconds: row.duration_seconds,
  error: row.error,
  startedAt: row.started_at.toISOString(),
  firstTurnAt: iso(row.first_turn_at),
  lastTurnAt: iso(row.last_turn_at),
  finishedAt: iso(row.finished_at),
})

export type TestStatus = 'queued' | 'running' | 'done' | 'failed'

export type CaseResult = {
  caseId: string
  kind: ExerciseCase['kind']
  label: string
  outcome: string
  replies: string[]
  reasons: string[]
}

export type TestResult = {
  parts: { goal: number; controls: number; size: number }
  targetsDone: number
  targets: number
  controlsKept: number
  controls: number
  cases: CaseResult[]
  error?: string
}

export type ExerciseTest = {
  id: string
  trialId: string
  exerciseId: string
  testNo: number
  linesAdded: number
  linesRemoved: number
  casesDone: number
  status: TestStatus
  result: TestResult | null
  score: number | null
  deliveredAt: string | null
  createdAt: string
  updatedAt: string
}

type ExerciseRow = {
  id: string
  title: string
  objective: string
  instructions: string
  section_title: string | null
  base_content: string
  cases: ExerciseCase[]
  status: Exercise['status']
}

const exerciseFromRow = (row: ExerciseRow): Exercise => ({
  id: row.id,
  title: row.title,
  objective: row.objective,
  instructions: row.instructions,
  sectionTitle: row.section_title,
  baseContent: row.base_content,
  cases: row.cases,
  status: row.status,
})

type TestRow = {
  id: string
  trial_id: string
  exercise_id: string
  test_no: number
  lines_added: number
  lines_removed: number
  cases_done: number
  status: TestStatus
  result: TestResult | null
  score: string | null
  delivered_at: Date | null
  created_at: Date
  updated_at: Date
}

const testColumns =
  'id, trial_id, exercise_id, test_no, lines_added, lines_removed, cases_done, status, result, score, delivered_at, created_at, updated_at'

const testFromRow = (row: TestRow): ExerciseTest => ({
  id: row.id,
  trialId: row.trial_id,
  exerciseId: row.exercise_id,
  testNo: row.test_no,
  linesAdded: row.lines_added,
  linesRemoved: row.lines_removed,
  casesDone: row.cases_done,
  status: row.status,
  result: row.result,
  score: row.score === null ? null : Number(row.score),
  deliveredAt: row.delivered_at ? row.delivered_at.toISOString() : null,
  createdAt: row.created_at.toISOString(),
  updatedAt: row.updated_at.toISOString(),
})

const testRef = (candidateId: string, testId: string): SealedRef => ({
  subject: { kind: 'candidate', id: candidateId },
  field: 'exercise_content',
  tier: 'personal',
  scope: testId,
})

const transcriptRef = (candidateId: string, callId: string): SealedRef => ({
  subject: { kind: 'candidate', id: candidateId },
  field: 'call_transcript',
  tier: 'personal',
  scope: callId,
})

export class TrialStore {
  constructor(
    private readonly pool: Pool,
    private readonly vault: FieldVault,
  ) {}

  async setting<T>(key: string): Promise<T | undefined> {
    const { rows } = await this.pool.query<{ value: T }>(
      'SELECT value FROM recruiting_settings WHERE key = $1',
      [key],
    )
    return rows[0]?.value
  }

  async saveSetting(key: string, value: unknown): Promise<void> {
    await this.pool.query(
      `INSERT INTO recruiting_settings (key, value) VALUES ($1, $2)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
      [key, JSON.stringify(value)],
    )
  }

  async addScenario(input: ScenarioInput): Promise<Scenario> {
    const { rows } = await this.pool.query<ScenarioRow>(
      `INSERT INTO recruiting_call_scenarios
        (id, title, kind, difficulty, persona_name, persona_role, school_name, persona, briefing, objective,
         scorecard, eval_prompt, voice_id, estimated_minutes)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) RETURNING *`,
      [
        randomUUID(),
        input.title,
        input.kind,
        input.difficulty,
        input.personaName,
        input.personaRole,
        input.schoolName,
        JSON.stringify(input.persona),
        JSON.stringify(input.briefing),
        input.objective,
        JSON.stringify(input.scorecard),
        input.evalPrompt,
        input.voiceId,
        input.estimatedMinutes,
      ],
    )
    return scenarioFromRow(rows[0] as ScenarioRow)
  }

  async listScenarios(status: Scenario['status'] = 'active'): Promise<Scenario[]> {
    const { rows } = await this.pool.query<ScenarioRow>(
      'SELECT * FROM recruiting_call_scenarios WHERE status = $1 ORDER BY created_at, id',
      [status],
    )
    return rows.map(scenarioFromRow)
  }

  async scenarios(ids: string[]): Promise<Scenario[]> {
    if (ids.length === 0) return []
    const { rows } = await this.pool.query<ScenarioRow>(
      'SELECT * FROM recruiting_call_scenarios WHERE id = ANY($1)',
      [ids],
    )
    const byId = new Map(rows.map((row) => [row.id, scenarioFromRow(row)]))
    return ids.flatMap((id) => byId.get(id) ?? [])
  }

  async setScenarioStatus(id: string, status: Scenario['status']): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      'UPDATE recruiting_call_scenarios SET status = $2, updated_at = now() WHERE id = $1',
      [id, status],
    )
    return (rowCount ?? 0) > 0
  }

  private async session(where: string, value: string): Promise<TrialSession | undefined> {
    const { rows } = await this.pool.query<{
      id: string
      application_id: string
      candidate_id: string
      candidate_name: string
      opening_id: string
      opening_title: string
      stage: string
      kind: string
      status: string
      expires_at: Date
      invited_at: Date
      consent_at: Date | null
      plan: TrialPlan
    }>(
      `SELECT t.id, t.application_id, a.candidate_id, coalesce(a.contact_name, c.name) AS candidate_name,
              o.id AS opening_id, o.title AS opening_title, t.stage, t.kind, t.status, t.expires_at, t.invited_at, t.consent_at, t.plan
       FROM recruiting_trials t
       JOIN recruiting_applications a ON a.id = t.application_id
       JOIN recruiting_candidates c ON c.id = a.candidate_id
       JOIN recruiting_openings o ON o.id = a.opening_id
       WHERE ${where} = $1`,
      [value],
    )
    const row = rows[0]
    if (!row) return undefined
    return {
      id: row.id,
      applicationId: row.application_id,
      candidateId: row.candidate_id,
      candidateName: row.candidate_name,
      openingId: row.opening_id,
      openingTitle: row.opening_title,
      stage: row.stage,
      kind: row.kind,
      status: row.status,
      expiresAt: row.expires_at.toISOString(),
      invitedAt: row.invited_at.toISOString(),
      consentAt: iso(row.consent_at),
      plan: row.plan,
    }
  }

  sessionByExternalId(externalId: string) {
    return this.session('t.external_id', externalId)
  }

  sessionById(id: string) {
    return this.session('t.id', id)
  }

  async setConsent(trialId: string, at: Date): Promise<void> {
    await this.pool.query(
      'UPDATE recruiting_trials SET consent_at = COALESCE(consent_at, $2), updated_at = now() WHERE id = $1',
      [trialId, at],
    )
  }

  async setPlan(trialId: string, plan: TrialPlan): Promise<void> {
    await this.pool.query('UPDATE recruiting_trials SET plan = $2, updated_at = now() WHERE id = $1', [
      trialId,
      JSON.stringify(plan),
    ])
  }

  async setExpiry(trialId: string, at: Date): Promise<void> {
    await this.pool.query('UPDATE recruiting_trials SET expires_at = $2, updated_at = now() WHERE id = $1', [
      trialId,
      at,
    ])
  }

  async calls(trialId: string): Promise<TrialCall[]> {
    const { rows } = await this.pool.query<CallRow>(
      'SELECT * FROM recruiting_trial_calls WHERE trial_id = $1 ORDER BY step, started_at, id',
      [trialId],
    )
    return rows.map(callFromRow)
  }

  async callsOf(trialIds: string[]): Promise<TrialCall[]> {
    if (trialIds.length === 0) return []
    const { rows } = await this.pool.query<CallRow>(
      'SELECT * FROM recruiting_trial_calls WHERE trial_id = ANY($1) ORDER BY step, started_at, id',
      [trialIds],
    )
    return rows.map(callFromRow)
  }

  async call(id: string): Promise<TrialCall | undefined> {
    const { rows } = await this.pool.query<CallRow>('SELECT * FROM recruiting_trial_calls WHERE id = $1', [
      id,
    ])
    return rows[0] ? callFromRow(rows[0]) : undefined
  }

  async hasTrialData(trialId: string): Promise<boolean> {
    const { rows } = await this.pool.query<{ stored: boolean }>(
      `SELECT consent_at IS NOT NULL OR result IS NOT NULL
         OR EXISTS (SELECT 1 FROM recruiting_trial_calls WHERE trial_id = $1)
         OR EXISTS (SELECT 1 FROM recruiting_trial_exercise_tests WHERE trial_id = $1) AS stored
       FROM recruiting_trials WHERE id = $1`,
      [trialId],
    )
    return rows[0]?.stored ?? false
  }

  async eraseTrial(session: TrialSession, at: Date): Promise<boolean> {
    const client = await this.pool.connect()
    try {
      await client.query('BEGIN')
      await client.query('SELECT id FROM recruiting_trials WHERE id = $1 FOR UPDATE', [session.id])
      const { rowCount: live } = await client.query(
        `SELECT 1 FROM recruiting_trial_calls WHERE trial_id = $1 AND status = 'running'`,
        [session.id],
      )
      if ((live ?? 0) > 0) {
        await client.query('ROLLBACK')
        return false
      }
      await client.query('DELETE FROM recruiting_trial_exercise_tests WHERE trial_id = $1', [session.id])
      await client.query('DELETE FROM recruiting_trial_calls WHERE trial_id = $1', [session.id])
      await client.query(
        `UPDATE recruiting_trials SET status = 'failed', score = NULL, result = NULL, consent_at = NULL,
           completed_at = COALESCE(completed_at, $2), updated_at = $2 WHERE id = $1`,
        [session.id, at],
      )
      await client.query(
        `UPDATE recruiting_application_events
         SET summary = 'A nota foi apagada a pedido da pessoa candidata', data = data - 'score'
         WHERE application_id = $1 AND type = 'trial_done' AND data->>'stage' = $2`,
        [session.applicationId, session.stage],
      )
      await client.query('COMMIT')
      return true
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }
  }

  async startCall(input: {
    trialId: string
    step: number
    scenarioId: string
    at: Date
    canStart: (calls: TrialCall[]) => boolean
  }): Promise<TrialCall | undefined> {
    const client = await this.pool.connect()
    try {
      await client.query('BEGIN')
      await client.query('SELECT id FROM recruiting_trials WHERE id = $1 FOR UPDATE', [input.trialId])
      const { rows } = await client.query<CallRow>(
        'SELECT * FROM recruiting_trial_calls WHERE trial_id = $1 AND step = $2 ORDER BY started_at, id',
        [input.trialId, input.step],
      )
      if (!input.canStart(rows.map(callFromRow))) {
        await client.query('ROLLBACK')
        return undefined
      }
      const inserted = await client.query<CallRow>(
        `INSERT INTO recruiting_trial_calls (id, trial_id, step, scenario_id, status, started_at)
         VALUES ($1, $2, $3, $4, 'running', $5) RETURNING *`,
        [randomUUID(), input.trialId, input.step, input.scenarioId, input.at],
      )
      await client.query('COMMIT')
      return callFromRow(inserted.rows[0] as CallRow)
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }
  }

  async dropCall(id: string): Promise<void> {
    await this.pool.query(`DELETE FROM recruiting_trial_calls WHERE id = $1 AND status = 'running'`, [id])
  }

  async noteTurn(id: string, at: Date): Promise<void> {
    await this.pool.query(
      `UPDATE recruiting_trial_calls SET first_turn_at = COALESCE(first_turn_at, $2), last_turn_at = $2
       WHERE id = $1 AND status = 'running'`,
      [id, at],
    )
  }

  async conversationTaken(conversationId: string, exceptId: string): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      'SELECT 1 FROM recruiting_trial_calls WHERE conversation_id = $1 AND id <> $2',
      [conversationId, exceptId],
    )
    return (rowCount ?? 0) > 0
  }

  async finishCall(id: string, conversationId: string, at: Date): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      `UPDATE recruiting_trial_calls SET conversation_id = $2, status = 'grading', finished_at = $3
       WHERE id = $1 AND status = 'running'`,
      [id, conversationId, at],
    )
    return (rowCount ?? 0) > 0
  }

  async gradeCall(
    call: { id: string; candidateId: string },
    input: {
      transcript: string
      coaching: Coaching | null
      score: number | null
      durationSeconds: number | null
    },
  ): Promise<void> {
    await this.pool.query(
      `UPDATE recruiting_trial_calls SET status = 'done', transcript = $2, coaching = $3, score = $4, duration_seconds = $5,
         error = NULL WHERE id = $1 AND status = 'grading'`,
      [
        call.id,
        await this.vault.seal(transcriptRef(call.candidateId, call.id), input.transcript),
        input.coaching ? JSON.stringify(input.coaching) : null,
        input.score,
        input.durationSeconds,
      ],
    )
  }

  async failCall(input: {
    id: string
    error: string
    at: Date
    durationSeconds?: number | null
  }): Promise<void> {
    await this.pool.query(
      `UPDATE recruiting_trial_calls SET status = 'failed', error = $2,
         duration_seconds = COALESCE($3, duration_seconds), finished_at = COALESCE(finished_at, $4)
       WHERE id = $1 AND status IN ('running', 'grading')`,
      [input.id, input.error, input.durationSeconds ?? null, input.at],
    )
  }

  async callsToGrade(settledBefore: Date, limit = 20): Promise<TrialCall[]> {
    const { rows } = await this.pool.query<CallRow>(
      `SELECT * FROM recruiting_trial_calls WHERE status = 'grading' AND finished_at <= $1 ORDER BY finished_at LIMIT $2`,
      [settledBefore, limit],
    )
    return rows.map(callFromRow)
  }

  async closeAbandoned(startedBefore: Date, at: Date): Promise<number> {
    const { rowCount } = await this.pool.query(
      `UPDATE recruiting_trial_calls SET status = 'failed', error = 'abandoned', finished_at = $2
       WHERE status = 'running' AND started_at < $1`,
      [startedBefore, at],
    )
    return rowCount ?? 0
  }

  async readTranscripts(
    reader: Reader,
    candidateId: string,
    callIds: string[],
  ): Promise<Map<string, string>> {
    if (callIds.length === 0) return new Map()
    const { rows } = await this.pool.query<{ id: string; transcript: string | null }>(
      'SELECT id, transcript FROM recruiting_trial_calls WHERE id = ANY($1)',
      [callIds],
    )
    const values = await this.vault.read(
      reader,
      rows.map((row) => ({ ...transcriptRef(candidateId, row.id), sealed: row.transcript })),
    )
    const out = new Map<string, string>()
    rows.forEach((row, index) => {
      const value = values[index]
      if (value) out.set(row.id, value)
    })
    return out
  }

  async addExercise(input: ExerciseInput): Promise<Exercise> {
    const { rows } = await this.pool.query<ExerciseRow>(
      `INSERT INTO recruiting_call_exercises (id, title, objective, instructions, section_title, base_content, cases)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [
        randomUUID(),
        input.title,
        input.objective,
        input.instructions,
        input.sectionTitle,
        input.baseContent,
        JSON.stringify(input.cases),
      ],
    )
    return exerciseFromRow(rows[0] as ExerciseRow)
  }

  async listExercises(status: Exercise['status'] = 'active'): Promise<Exercise[]> {
    const { rows } = await this.pool.query<ExerciseRow>(
      'SELECT * FROM recruiting_call_exercises WHERE status = $1 ORDER BY created_at, id',
      [status],
    )
    return rows.map(exerciseFromRow)
  }

  async exercise(id: string): Promise<Exercise | undefined> {
    const { rows } = await this.pool.query<ExerciseRow>(
      'SELECT * FROM recruiting_call_exercises WHERE id = $1',
      [id],
    )
    return rows[0] ? exerciseFromRow(rows[0]) : undefined
  }

  async setExerciseStatus(id: string, status: Exercise['status']): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      'UPDATE recruiting_call_exercises SET status = $2, updated_at = now() WHERE id = $1',
      [id, status],
    )
    return (rowCount ?? 0) > 0
  }

  async tests(trialId: string): Promise<ExerciseTest[]> {
    const { rows } = await this.pool.query<TestRow>(
      `SELECT ${testColumns} FROM recruiting_trial_exercise_tests WHERE trial_id = $1 ORDER BY test_no`,
      [trialId],
    )
    return rows.map(testFromRow)
  }

  async addTest(input: {
    trialId: string
    exerciseId: string
    candidateId: string
    content: string
    linesAdded: number
    linesRemoved: number
    at: Date
    canAdd: (tests: ExerciseTest[]) => boolean
  }): Promise<ExerciseTest | undefined> {
    const client = await this.pool.connect()
    try {
      await client.query('BEGIN')
      await client.query('SELECT id FROM recruiting_trials WHERE id = $1 FOR UPDATE', [input.trialId])
      const { rows } = await client.query<TestRow>(
        `SELECT ${testColumns} FROM recruiting_trial_exercise_tests WHERE trial_id = $1 ORDER BY test_no`,
        [input.trialId],
      )
      const existing = rows.map(testFromRow)
      if (!input.canAdd(existing)) {
        await client.query('ROLLBACK')
        return undefined
      }
      const id = randomUUID()
      const inserted = await client.query<TestRow>(
        `INSERT INTO recruiting_trial_exercise_tests
          (id, trial_id, exercise_id, test_no, content, lines_added, lines_removed, status, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'queued', $8, $8) RETURNING ${testColumns}`,
        [
          id,
          input.trialId,
          input.exerciseId,
          Math.max(0, ...existing.map((test) => test.testNo)) + 1,
          await this.vault.seal(testRef(input.candidateId, id), input.content),
          input.linesAdded,
          input.linesRemoved,
          input.at,
        ],
      )
      await client.query('COMMIT')
      return testFromRow(inserted.rows[0] as TestRow)
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }
  }

  async claimTest(at: Date, staleBefore: Date): Promise<ExerciseTest | undefined> {
    const { rows } = await this.pool.query<TestRow>(
      `UPDATE recruiting_trial_exercise_tests SET status = 'running', cases_done = 0, updated_at = $1
       WHERE id = (
         SELECT id FROM recruiting_trial_exercise_tests
         WHERE status = 'queued' OR (status = 'running' AND updated_at < $2)
         ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED
       ) RETURNING ${testColumns}`,
      [at, staleBefore],
    )
    return rows[0] ? testFromRow(rows[0]) : undefined
  }

  async countCase(testId: string): Promise<void> {
    await this.pool.query(
      `UPDATE recruiting_trial_exercise_tests SET cases_done = cases_done + 1 WHERE id = $1 AND status = 'running'`,
      [testId],
    )
  }

  async readTestContent(reader: Reader, candidateId: string, testId: string): Promise<string | null> {
    const { rows } = await this.pool.query<{ content: string }>(
      'SELECT content FROM recruiting_trial_exercise_tests WHERE id = $1',
      [testId],
    )
    if (!rows[0]) return null
    return this.vault.readOne(reader, { ...testRef(candidateId, testId), sealed: rows[0].content })
  }

  async finishTest(
    id: string,
    input: { status: 'done' | 'failed'; result: TestResult; score: number | null; at: Date },
  ): Promise<void> {
    await this.pool.query(
      `UPDATE recruiting_trial_exercise_tests SET status = $2, result = $3, score = $4, updated_at = $5
       WHERE id = $1 AND status = 'running'`,
      [id, input.status, JSON.stringify(input.result), input.score, input.at],
    )
  }

  async deliverTest(trialId: string, testNo: number, at: Date): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      `UPDATE recruiting_trial_exercise_tests SET delivered_at = $3, updated_at = $3
       WHERE trial_id = $1 AND test_no = $2 AND status = 'done' AND delivered_at IS NULL
         AND NOT EXISTS (
           SELECT 1 FROM recruiting_trial_exercise_tests WHERE trial_id = $1 AND delivered_at IS NOT NULL
         )`,
      [trialId, testNo, at],
    )
    return (rowCount ?? 0) > 0
  }
}
