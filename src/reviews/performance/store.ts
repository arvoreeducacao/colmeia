import type { Pool } from '../../db/pool.js'
import type { ReviewModel } from './model.js'

export const cycleStatuses = ['draft', 'open', 'closed'] as const
export type CycleStatus = (typeof cycleStatuses)[number]

export const reviewStatuses = ['excluded', 'drafting', 'to_sign', 'signed', 'closed'] as const
export type ReviewStatus = (typeof reviewStatuses)[number]

export type ExcludedReason = 'too_new' | 'probation' | 'no_leader'

export type CycleRow = {
  id: string
  name: string
  periodStart: string
  periodEnd: string
  signBy: string
  calibrationOn: string
  conversationsBy: string
  minTenureDays: number
  model: ReviewModel
  status: CycleStatus
  createdBy: string | null
  createdAt: string
  openedAt: string | null
  closedAt: string | null
}

export type ReviewRow = {
  id: string
  cycleId: string
  personId: string
  reviewerId: string | null
  status: ReviewStatus
  excludedReason: ExcludedReason | null
  draft: string | null
  content: string | null
  placement: string | null
  draftAttempts: number
  draftedAt: string | null
  notifiedAt: string | null
  chasedAt: string | null
  signedBy: string | null
  signedAt: string | null
  calibratedBy: string | null
  calibratedAt: string | null
  closedBy: string | null
  closedAt: string | null
  updatedAt: string
}

type CycleDb = {
  id: string
  name: string
  period_start: string
  period_end: string
  sign_by: string
  calibration_on: string
  conversations_by: string
  min_tenure_days: number
  model: ReviewModel
  status: CycleStatus
  created_by: string | null
  created_at: Date
  opened_at: Date | null
  closed_at: Date | null
}

type ReviewDb = {
  id: string
  cycle_id: string
  person_id: string
  reviewer_id: string | null
  status: ReviewStatus
  excluded_reason: ExcludedReason | null
  draft: string | null
  content: string | null
  placement: string | null
  draft_attempts: number
  drafted_at: Date | null
  notified_at: Date | null
  chased_at: Date | null
  signed_by: string | null
  signed_at: Date | null
  calibrated_by: string | null
  calibrated_at: Date | null
  closed_by: string | null
  closed_at: Date | null
  updated_at: Date
}

const iso = (value: Date | null) => (value ? value.toISOString() : null)

const cycleFromRow = (row: CycleDb): CycleRow => ({
  id: row.id,
  name: row.name,
  periodStart: row.period_start,
  periodEnd: row.period_end,
  signBy: row.sign_by,
  calibrationOn: row.calibration_on,
  conversationsBy: row.conversations_by,
  minTenureDays: row.min_tenure_days,
  model: row.model,
  status: row.status,
  createdBy: row.created_by,
  createdAt: row.created_at.toISOString(),
  openedAt: iso(row.opened_at),
  closedAt: iso(row.closed_at),
})

const reviewFromRow = (row: ReviewDb): ReviewRow => ({
  id: row.id,
  cycleId: row.cycle_id,
  personId: row.person_id,
  reviewerId: row.reviewer_id,
  status: row.status,
  excludedReason: row.excluded_reason,
  draft: row.draft,
  content: row.content,
  placement: row.placement,
  draftAttempts: row.draft_attempts,
  draftedAt: iso(row.drafted_at),
  notifiedAt: iso(row.notified_at),
  chasedAt: iso(row.chased_at),
  signedBy: row.signed_by,
  signedAt: iso(row.signed_at),
  calibratedBy: row.calibrated_by,
  calibratedAt: iso(row.calibrated_at),
  closedBy: row.closed_by,
  closedAt: iso(row.closed_at),
  updatedAt: row.updated_at.toISOString(),
})

export type CycleFields = Pick<
  CycleRow,
  | 'name'
  | 'periodStart'
  | 'periodEnd'
  | 'signBy'
  | 'calibrationOn'
  | 'conversationsBy'
  | 'minTenureDays'
  | 'model'
>

export type NewReview = Pick<ReviewRow, 'id' | 'personId' | 'reviewerId' | 'status' | 'excludedReason'>

export class PerformanceStore {
  constructor(private readonly pool: Pool) {}

  async createCycle(id: string, fields: CycleFields, createdBy: string): Promise<CycleRow> {
    const { rows } = await this.pool.query<CycleDb>(
      `INSERT INTO review_cycles
         (id, name, period_start, period_end, sign_by, calibration_on, conversations_by, min_tenure_days, model, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *`,
      [
        id,
        fields.name,
        fields.periodStart,
        fields.periodEnd,
        fields.signBy,
        fields.calibrationOn,
        fields.conversationsBy,
        fields.minTenureDays,
        fields.model,
        createdBy,
      ],
    )
    return cycleFromRow(rows[0] as CycleDb)
  }

  async updateCycle(id: string, fields: CycleFields): Promise<CycleRow | undefined> {
    const { rows } = await this.pool.query<CycleDb>(
      `UPDATE review_cycles SET name = $2, period_start = $3, period_end = $4, sign_by = $5, calibration_on = $6,
         conversations_by = $7, min_tenure_days = $8, model = $9
       WHERE id = $1 AND status = 'draft' RETURNING *`,
      [
        id,
        fields.name,
        fields.periodStart,
        fields.periodEnd,
        fields.signBy,
        fields.calibrationOn,
        fields.conversationsBy,
        fields.minTenureDays,
        fields.model,
      ],
    )
    return rows[0] ? cycleFromRow(rows[0]) : undefined
  }

  async cycle(id: string): Promise<CycleRow | undefined> {
    const { rows } = await this.pool.query<CycleDb>('SELECT * FROM review_cycles WHERE id = $1', [id])
    return rows[0] ? cycleFromRow(rows[0]) : undefined
  }

  async cycles(): Promise<CycleRow[]> {
    const { rows } = await this.pool.query<CycleDb>(
      'SELECT * FROM review_cycles ORDER BY period_end DESC, id',
    )
    return rows.map(cycleFromRow)
  }

  async openCycle(id: string, reviews: readonly NewReview[]): Promise<boolean> {
    const client = await this.pool.connect()
    try {
      await client.query('BEGIN')
      const opened = await client.query(
        "UPDATE review_cycles SET status = 'open', opened_at = now() WHERE id = $1 AND status = 'draft'",
        [id],
      )
      if ((opened.rowCount ?? 0) === 0) {
        await client.query('ROLLBACK')
        return false
      }
      for (const review of reviews) {
        await client.query(
          `INSERT INTO performance_reviews (id, cycle_id, person_id, reviewer_id, status, excluded_reason)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [review.id, id, review.personId, review.reviewerId, review.status, review.excludedReason],
        )
      }
      await client.query('COMMIT')
      return true
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }
  }

  async closeCycle(id: string): Promise<boolean> {
    const result = await this.pool.query(
      "UPDATE review_cycles SET status = 'closed', closed_at = now() WHERE id = $1 AND status = 'open'",
      [id],
    )
    return (result.rowCount ?? 0) > 0
  }

  async reviewsOf(cycleIds: readonly string[]): Promise<ReviewRow[]> {
    if (cycleIds.length === 0) return []
    const { rows } = await this.pool.query<ReviewDb>(
      'SELECT * FROM performance_reviews WHERE cycle_id = ANY($1) ORDER BY cycle_id, id',
      [cycleIds],
    )
    return rows.map(reviewFromRow)
  }

  async review(id: string): Promise<ReviewRow | undefined> {
    const { rows } = await this.pool.query<ReviewDb>('SELECT * FROM performance_reviews WHERE id = $1', [id])
    return rows[0] ? reviewFromRow(rows[0]) : undefined
  }

  async ofPerson(personId: string): Promise<ReviewRow[]> {
    const { rows } = await this.pool.query<ReviewDb>(
      'SELECT * FROM performance_reviews WHERE person_id = $1 ORDER BY updated_at DESC, id',
      [personId],
    )
    return rows.map(reviewFromRow)
  }

  async drafting(limit: number): Promise<ReviewRow[]> {
    const { rows } = await this.pool.query<ReviewDb>(
      `SELECT r.* FROM performance_reviews r JOIN review_cycles c ON c.id = r.cycle_id
       WHERE r.status = 'drafting' AND c.status = 'open' ORDER BY r.draft_attempts, r.id LIMIT $1`,
      [limit],
    )
    return rows.map(reviewFromRow)
  }

  async countDraftAttempt(id: string): Promise<number> {
    const { rows } = await this.pool.query<{ draft_attempts: number }>(
      'UPDATE performance_reviews SET draft_attempts = draft_attempts + 1 WHERE id = $1 RETURNING draft_attempts',
      [id],
    )
    return rows[0]?.draft_attempts ?? 0
  }

  async saveDraft(id: string, draft: string | null, content: string): Promise<boolean> {
    const result = await this.pool.query(
      `UPDATE performance_reviews SET status = 'to_sign', draft = $2, content = $3, drafted_at = now(), updated_at = now()
       WHERE id = $1 AND status = 'drafting'`,
      [id, draft, content],
    )
    return (result.rowCount ?? 0) > 0
  }

  async saveContent(id: string, content: string): Promise<boolean> {
    const result = await this.pool.query(
      `UPDATE performance_reviews SET content = $2, updated_at = now() WHERE id = $1 AND status = 'to_sign'`,
      [id, content],
    )
    return (result.rowCount ?? 0) > 0
  }

  async sign(id: string, placement: string, signedBy: string): Promise<boolean> {
    const result = await this.pool.query(
      `UPDATE performance_reviews SET status = 'signed', placement = $2, signed_by = $3, signed_at = now(), updated_at = now()
       WHERE id = $1 AND status = 'to_sign'`,
      [id, placement, signedBy],
    )
    return (result.rowCount ?? 0) > 0
  }

  async calibrate(id: string, placement: string, calibratedBy: string): Promise<boolean> {
    const result = await this.pool.query(
      `UPDATE performance_reviews SET placement = $2, calibrated_by = $3, calibrated_at = now(), updated_at = now()
       WHERE id = $1 AND status = 'signed'`,
      [id, placement, calibratedBy],
    )
    return (result.rowCount ?? 0) > 0
  }

  async uncalibrate(id: string, placement: string): Promise<boolean> {
    const result = await this.pool.query(
      `UPDATE performance_reviews SET placement = $2, calibrated_by = NULL, calibrated_at = NULL, updated_at = now()
       WHERE id = $1 AND status = 'signed'`,
      [id, placement],
    )
    return (result.rowCount ?? 0) > 0
  }

  async close(id: string, closedBy: string): Promise<boolean> {
    const result = await this.pool.query(
      `UPDATE performance_reviews SET status = 'closed', closed_by = $2, closed_at = now(), updated_at = now()
       WHERE id = $1 AND status = 'signed'`,
      [id, closedBy],
    )
    return (result.rowCount ?? 0) > 0
  }

  async markNotified(ids: readonly string[]): Promise<void> {
    if (ids.length === 0) return
    await this.pool.query('UPDATE performance_reviews SET notified_at = now() WHERE id = ANY($1)', [ids])
  }

  async markChased(ids: readonly string[], at: Date): Promise<void> {
    if (ids.length === 0) return
    await this.pool.query('UPDATE performance_reviews SET chased_at = $2 WHERE id = ANY($1)', [ids, at])
  }
}
