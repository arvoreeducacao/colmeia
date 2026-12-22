import { randomUUID } from 'node:crypto'
import type { Pool, PoolClient } from '../../db/pool.js'
import type { ExtraQuestions, QuestionPart } from './model.js'

export const periodStatuses = ['open', 'confirmed', 'ended', 'cancelled'] as const
export type PeriodStatus = (typeof periodStatuses)[number]

export const checkpointStatuses = ['scheduled', 'asking', 'ready', 'decided', 'missed', 'closed'] as const
export type CheckpointStatus = (typeof checkpointStatuses)[number]

export const decisions = ['continue', 'end'] as const
export type Decision = (typeof decisions)[number]

export const respondents = ['person', 'leader'] as const
export type Respondent = (typeof respondents)[number]

export type PeriodRow = {
  id: string
  personId: string
  startDate: string
  applicationId: string | null
  partnerId: string | null
  source: 'admission' | 'people_team'
  startedBy: string | null
  status: PeriodStatus
  cancelReason: string | null
  createdAt: string
  closedAt: string | null
}

export type CheckpointRow = {
  id: string
  periodId: string
  day: number
  askOn: string
  readOn: string
  dueOn: string
  status: CheckpointStatus
  reading: string | null
  readAt: string | null
  readAttempts: number
  decision: Decision | null
  decisionNote: string | null
  decidedBy: string | null
  decidedAt: string | null
  calledAt: string | null
  overdueCalledAt: string | null
}

export type CheckinRow = {
  id: string
  checkpointId: string
  respondent: Respondent
  respondentId: string
  askedAt: string | null
  answer: string | null
  answeredAt: string | null
}

export type StoredQuestionPart = { questions: string[]; approved: boolean; approvedAt: string | null }

type PeriodDb = {
  id: string
  person_id: string
  start_date: string
  application_id: string | null
  partner_id: string | null
  source: PeriodRow['source']
  started_by: string | null
  status: PeriodStatus
  cancel_reason: string | null
  created_at: Date
  closed_at: Date | null
}

type CheckpointDb = {
  id: string
  period_id: string
  day: number
  ask_on: string
  read_on: string
  due_on: string
  status: CheckpointStatus
  reading: string | null
  read_at: Date | null
  read_attempts: number
  decision: Decision | null
  decision_note: string | null
  decided_by: string | null
  decided_at: Date | null
  called_at: Date | null
  overdue_called_at: Date | null
}

type CheckinDb = {
  id: string
  checkpoint_id: string
  respondent: Respondent
  respondent_id: string
  asked_at: Date | null
  answer: string | null
  answered_at: Date | null
}

const iso = (value: Date | null) => (value ? value.toISOString() : null)

const periodFromRow = (row: PeriodDb): PeriodRow => ({
  id: row.id,
  personId: row.person_id,
  startDate: row.start_date,
  applicationId: row.application_id,
  partnerId: row.partner_id,
  source: row.source,
  startedBy: row.started_by,
  status: row.status,
  cancelReason: row.cancel_reason,
  createdAt: row.created_at.toISOString(),
  closedAt: iso(row.closed_at),
})

const checkpointFromRow = (row: CheckpointDb): CheckpointRow => ({
  id: row.id,
  periodId: row.period_id,
  day: row.day,
  askOn: row.ask_on,
  readOn: row.read_on,
  dueOn: row.due_on,
  status: row.status,
  reading: row.reading,
  readAt: iso(row.read_at),
  readAttempts: row.read_attempts,
  decision: row.decision,
  decisionNote: row.decision_note,
  decidedBy: row.decided_by,
  decidedAt: iso(row.decided_at),
  calledAt: iso(row.called_at),
  overdueCalledAt: iso(row.overdue_called_at),
})

const checkinFromRow = (row: CheckinDb): CheckinRow => ({
  id: row.id,
  checkpointId: row.checkpoint_id,
  respondent: row.respondent,
  respondentId: row.respondent_id,
  askedAt: iso(row.asked_at),
  answer: row.answer,
  answeredAt: iso(row.answered_at),
})

export type NewPeriod = Omit<PeriodRow, 'status' | 'cancelReason' | 'createdAt' | 'closedAt'> & {
  checkpoints: Pick<CheckpointRow, 'id' | 'day' | 'askOn' | 'readOn' | 'dueOn' | 'status'>[]
}

export class ProbationStore {
  constructor(private readonly pool: Pool) {}

  async createPeriod(input: NewPeriod): Promise<PeriodRow | undefined> {
    const client = await this.pool.connect()
    try {
      await client.query('BEGIN')
      const { rows } = await client.query<PeriodDb>(
        `INSERT INTO probation_periods (id, person_id, start_date, application_id, partner_id, source, started_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (person_id) WHERE status = 'open' DO NOTHING RETURNING *`,
        [
          input.id,
          input.personId,
          input.startDate,
          input.applicationId,
          input.partnerId,
          input.source,
          input.startedBy,
        ],
      )
      if (!rows[0]) {
        await client.query('ROLLBACK')
        return undefined
      }
      for (const checkpoint of input.checkpoints) {
        await client.query(
          `INSERT INTO probation_checkpoints (id, period_id, day, ask_on, read_on, due_on, status)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [
            checkpoint.id,
            input.id,
            checkpoint.day,
            checkpoint.askOn,
            checkpoint.readOn,
            checkpoint.dueOn,
            checkpoint.status,
          ],
        )
      }
      await client.query('COMMIT')
      return periodFromRow(rows[0])
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }
  }

  async period(id: string): Promise<PeriodRow | undefined> {
    const { rows } = await this.pool.query<PeriodDb>('SELECT * FROM probation_periods WHERE id = $1', [id])
    return rows[0] ? periodFromRow(rows[0]) : undefined
  }

  async openOfPerson(personId: string): Promise<PeriodRow | undefined> {
    const { rows } = await this.pool.query<PeriodDb>(
      "SELECT * FROM probation_periods WHERE person_id = $1 AND status = 'open'",
      [personId],
    )
    return rows[0] ? periodFromRow(rows[0]) : undefined
  }

  async latestOfPerson(personId: string): Promise<PeriodRow | undefined> {
    const { rows } = await this.pool.query<PeriodDb>(
      `SELECT * FROM probation_periods WHERE person_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [personId],
    )
    return rows[0] ? periodFromRow(rows[0]) : undefined
  }

  async periods(filter: { open?: boolean } = {}): Promise<PeriodRow[]> {
    const { rows } = await this.pool.query<PeriodDb>(
      `SELECT * FROM probation_periods WHERE ($1::boolean IS NULL OR (status = 'open') = $1)
       ORDER BY start_date DESC, id`,
      [filter.open ?? null],
    )
    return rows.map(periodFromRow)
  }

  async closePeriod(
    id: string,
    status: Exclude<PeriodStatus, 'open'>,
    reason: string | null = null,
  ): Promise<boolean> {
    const client = await this.pool.connect()
    try {
      await client.query('BEGIN')
      const result = await client.query(
        `UPDATE probation_periods SET status = $2, cancel_reason = $3, closed_at = now()
         WHERE id = $1 AND status = 'open'`,
        [id, status, reason],
      )
      if ((result.rowCount ?? 0) > 0) {
        await client.query(
          `UPDATE probation_checkpoints SET status = 'closed'
           WHERE period_id = $1 AND status IN ('scheduled', 'asking', 'ready')`,
          [id],
        )
      }
      await client.query('COMMIT')
      return (result.rowCount ?? 0) > 0
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }
  }

  async checkpoints(periodIds: readonly string[]): Promise<CheckpointRow[]> {
    if (periodIds.length === 0) return []
    const { rows } = await this.pool.query<CheckpointDb>(
      'SELECT * FROM probation_checkpoints WHERE period_id = ANY($1) ORDER BY period_id, day',
      [periodIds],
    )
    return rows.map(checkpointFromRow)
  }

  async checkpoint(id: string): Promise<CheckpointRow | undefined> {
    const { rows } = await this.pool.query<CheckpointDb>(
      'SELECT * FROM probation_checkpoints WHERE id = $1',
      [id],
    )
    return rows[0] ? checkpointFromRow(rows[0]) : undefined
  }

  async moveCheckpoint(
    id: string,
    from: readonly CheckpointStatus[],
    to: CheckpointStatus,
  ): Promise<boolean> {
    const result = await this.pool.query(
      'UPDATE probation_checkpoints SET status = $3 WHERE id = $1 AND status = ANY($2)',
      [id, from, to],
    )
    return (result.rowCount ?? 0) > 0
  }

  async countReadAttempt(id: string): Promise<number> {
    const { rows } = await this.pool.query<{ read_attempts: number }>(
      'UPDATE probation_checkpoints SET read_attempts = read_attempts + 1 WHERE id = $1 RETURNING read_attempts',
      [id],
    )
    return rows[0]?.read_attempts ?? 0
  }

  async saveReading(id: string, reading: string | null): Promise<boolean> {
    const result = await this.pool.query(
      `UPDATE probation_checkpoints SET status = 'ready', reading = $2, read_at = now()
       WHERE id = $1 AND status = 'asking'`,
      [id, reading],
    )
    return (result.rowCount ?? 0) > 0
  }

  async markCalled(id: string, column: 'called_at' | 'overdue_called_at'): Promise<boolean> {
    const result = await this.pool.query(
      `UPDATE probation_checkpoints SET ${column} = now() WHERE id = $1 AND ${column} IS NULL`,
      [id],
    )
    return (result.rowCount ?? 0) > 0
  }

  async decide(
    id: string,
    input: { decision: Decision; note: string | null; decidedBy: string },
  ): Promise<boolean> {
    const result = await this.pool.query(
      `UPDATE probation_checkpoints
       SET status = 'decided', decision = $2, decision_note = $3, decided_by = $4, decided_at = now()
       WHERE id = $1 AND status IN ('scheduled', 'asking', 'ready')`,
      [id, input.decision, input.note, input.decidedBy],
    )
    return (result.rowCount ?? 0) > 0
  }

  async addCheckin(input: Pick<CheckinRow, 'id' | 'checkpointId' | 'respondent' | 'respondentId'>) {
    await this.pool.query(
      `INSERT INTO probation_checkins (id, checkpoint_id, respondent, respondent_id)
       VALUES ($1, $2, $3, $4) ON CONFLICT (checkpoint_id, respondent) DO NOTHING`,
      [input.id, input.checkpointId, input.respondent, input.respondentId],
    )
  }

  async checkins(checkpointIds: readonly string[]): Promise<CheckinRow[]> {
    if (checkpointIds.length === 0) return []
    const { rows } = await this.pool.query<CheckinDb>(
      `SELECT * FROM probation_checkins WHERE checkpoint_id = ANY($1)
       ORDER BY checkpoint_id, CASE respondent WHEN 'person' THEN 0 ELSE 1 END`,
      [checkpointIds],
    )
    return rows.map(checkinFromRow)
  }

  async checkin(id: string): Promise<CheckinRow | undefined> {
    const { rows } = await this.pool.query<CheckinDb>('SELECT * FROM probation_checkins WHERE id = $1', [id])
    return rows[0] ? checkinFromRow(rows[0]) : undefined
  }

  async extraQuestions(): Promise<ExtraQuestions> {
    const { rows } = await this.pool.query<{ respondent: Respondent; text: string }>(
      'SELECT respondent, text FROM probation_questions ORDER BY respondent, position',
    )
    const of = (respondent: Respondent) =>
      rows.filter((row) => row.respondent === respondent).map((row) => row.text)
    return { person: of('person'), leader: of('leader') }
  }

  async questionParts(): Promise<Map<Respondent, StoredQuestionPart>> {
    const { rows } = await this.pool.query<{
      respondent: Respondent
      questions: string[]
      approved: boolean
      last_approved_at: Date | null
    }>(
      `SELECT respondent, questions, approved_at IS NOT NULL AS approved, last_approved_at
       FROM probation_question_parts`,
    )
    return new Map(
      rows.map((row) => [
        row.respondent,
        {
          questions: row.questions,
          approved: row.approved,
          approvedAt: row.last_approved_at?.toISOString() ?? null,
        },
      ]),
    )
  }

  async saveQuestionDraft({ respondent, questions }: QuestionPart, updatedBy: string): Promise<void> {
    await this.pool.query(
      `INSERT INTO probation_question_parts (respondent, questions, updated_by) VALUES ($1, $2, $3)
       ON CONFLICT (respondent) DO UPDATE SET questions = excluded.questions,
         updated_by = excluded.updated_by, updated_at = now(), approved_at = NULL`,
      [respondent, questions, updatedBy],
    )
  }

  async approveQuestions({ respondent, questions }: QuestionPart, updatedBy: string): Promise<void> {
    await this.replaceQuestions(respondent, questions, updatedBy, (client) =>
      client.query(
        `INSERT INTO probation_question_parts (respondent, questions, updated_by, approved_at, last_approved_at)
         VALUES ($1, $2, $3, now(), now())
         ON CONFLICT (respondent) DO UPDATE SET questions = excluded.questions,
           updated_by = excluded.updated_by, updated_at = now(), approved_at = now(), last_approved_at = now()`,
        [respondent, questions, updatedBy],
      ),
    )
  }

  async removeLeaderQuestions(updatedBy: string): Promise<void> {
    await this.replaceQuestions('leader', [], updatedBy, (client) =>
      client.query("DELETE FROM probation_question_parts WHERE respondent = 'leader'"),
    )
  }

  private async replaceQuestions(
    respondent: Respondent,
    questions: readonly string[],
    updatedBy: string,
    record: (client: PoolClient) => Promise<unknown>,
  ): Promise<void> {
    const client = await this.pool.connect()
    try {
      await client.query('BEGIN')
      await client.query('DELETE FROM probation_questions WHERE respondent = $1', [respondent])
      for (const [position, text] of questions.entries()) {
        await client.query(
          `INSERT INTO probation_questions (id, respondent, position, text, updated_by)
           VALUES ($1, $2, $3, $4, $5)`,
          [randomUUID(), respondent, position, text, updatedBy],
        )
      }
      await record(client)
      await client.query('COMMIT')
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }
  }

  async markAsked(id: string): Promise<void> {
    await this.pool.query(
      'UPDATE probation_checkins SET asked_at = now() WHERE id = $1 AND asked_at IS NULL',
      [id],
    )
  }

  async saveAnswer(id: string, answer: string): Promise<void> {
    await this.pool.query(
      'UPDATE probation_checkins SET answer = $2, answered_at = coalesce(answered_at, now()) WHERE id = $1',
      [id, answer],
    )
  }
}
