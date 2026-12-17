import type { Pool } from '../db/pool.js'
import type { PlanSource, PlanStatus } from './model.js'

export type PlanRow = {
  id: string
  personId: string
  leaderId: string | null
  source: PlanSource
  sourceRef: string | null
  status: PlanStatus
  draft: string | null
  content: string | null
  draftAttempts: number
  draftedAt: string | null
  leaderNotifiedAt: string | null
  approvedBy: string | null
  approvedAt: string | null
  actionsTotal: number
  actionsDone: number
  nextDueOn: string | null
  nextCheckInOn: string | null
  lastCheckInAt: string | null
  closedBy: string | null
  closedAt: string | null
  createdBy: string | null
  createdAt: string
  updatedAt: string
}

type PlanDb = {
  id: string
  person_id: string
  leader_id: string | null
  source: PlanSource
  source_ref: string | null
  status: PlanStatus
  draft: string | null
  content: string | null
  draft_attempts: number
  drafted_at: Date | null
  leader_notified_at: Date | null
  approved_by: string | null
  approved_at: Date | null
  actions_total: number
  actions_done: number
  next_due_on: string | null
  next_check_in_on: string | null
  last_check_in_at: Date | null
  closed_by: string | null
  closed_at: Date | null
  created_by: string | null
  created_at: Date
  updated_at: Date
}

const iso = (value: Date | null) => (value ? value.toISOString() : null)

const fromRow = (row: PlanDb): PlanRow => ({
  id: row.id,
  personId: row.person_id,
  leaderId: row.leader_id,
  source: row.source,
  sourceRef: row.source_ref,
  status: row.status,
  draft: row.draft,
  content: row.content,
  draftAttempts: row.draft_attempts,
  draftedAt: iso(row.drafted_at),
  leaderNotifiedAt: iso(row.leader_notified_at),
  approvedBy: row.approved_by,
  approvedAt: iso(row.approved_at),
  actionsTotal: row.actions_total,
  actionsDone: row.actions_done,
  nextDueOn: row.next_due_on,
  nextCheckInOn: row.next_check_in_on,
  lastCheckInAt: iso(row.last_check_in_at),
  closedBy: row.closed_by,
  closedAt: iso(row.closed_at),
  createdBy: row.created_by,
  createdAt: row.created_at.toISOString(),
  updatedAt: row.updated_at.toISOString(),
})

export type NewPlan = Pick<PlanRow, 'id' | 'personId' | 'leaderId' | 'source' | 'sourceRef' | 'createdBy'>

export type Progress = { total: number; done: number; nextDueOn: string | null }

export class DevelopmentStore {
  constructor(private readonly pool: Pool) {}

  async create(plan: NewPlan): Promise<PlanRow | undefined> {
    const { rows } = await this.pool.query<PlanDb>(
      `INSERT INTO development_plans (id, person_id, leader_id, source, source_ref, status, created_by)
       VALUES ($1, $2, $3, $4, $5, 'drafting', $6)
       ON CONFLICT (person_id) WHERE status <> 'closed' DO NOTHING
       RETURNING *`,
      [plan.id, plan.personId, plan.leaderId, plan.source, plan.sourceRef, plan.createdBy],
    )
    return rows[0] ? fromRow(rows[0]) : undefined
  }

  async plan(id: string): Promise<PlanRow | undefined> {
    const { rows } = await this.pool.query<PlanDb>('SELECT * FROM development_plans WHERE id = $1', [id])
    return rows[0] ? fromRow(rows[0]) : undefined
  }

  async plans(): Promise<PlanRow[]> {
    const { rows } = await this.pool.query<PlanDb>(
      'SELECT * FROM development_plans ORDER BY created_at DESC, id',
    )
    return rows.map(fromRow)
  }

  async ofPerson(personId: string): Promise<PlanRow[]> {
    const { rows } = await this.pool.query<PlanDb>(
      'SELECT * FROM development_plans WHERE person_id = $1 ORDER BY created_at DESC, id',
      [personId],
    )
    return rows.map(fromRow)
  }

  async drafting(limit: number): Promise<PlanRow[]> {
    const { rows } = await this.pool.query<PlanDb>(
      "SELECT * FROM development_plans WHERE status = 'drafting' ORDER BY created_at LIMIT $1",
      [limit],
    )
    return rows.map(fromRow)
  }

  async toNotify(): Promise<PlanRow[]> {
    const { rows } = await this.pool.query<PlanDb>(
      "SELECT * FROM development_plans WHERE status = 'to_approve' AND leader_notified_at IS NULL",
    )
    return rows.map(fromRow)
  }

  async dueForCheckIn(today: string): Promise<PlanRow[]> {
    const { rows } = await this.pool.query<PlanDb>(
      "SELECT * FROM development_plans WHERE status = 'active' AND next_check_in_on <= $1",
      [today],
    )
    return rows.map(fromRow)
  }

  async countDraftAttempt(id: string): Promise<number> {
    const { rows } = await this.pool.query<{ draft_attempts: number }>(
      'UPDATE development_plans SET draft_attempts = draft_attempts + 1 WHERE id = $1 RETURNING draft_attempts',
      [id],
    )
    return rows[0]?.draft_attempts ?? 0
  }

  async saveDraft(id: string, draft: string | null, content: string, progress: Progress): Promise<boolean> {
    const result = await this.pool.query(
      `UPDATE development_plans SET draft = $2, content = $3, status = 'to_approve', drafted_at = now(),
         actions_total = $4, actions_done = $5, next_due_on = $6, updated_at = now()
       WHERE id = $1 AND status = 'drafting'`,
      [id, draft, content, progress.total, progress.done, progress.nextDueOn],
    )
    return (result.rowCount ?? 0) > 0
  }

  async saveContent(id: string, content: string, progress: Progress): Promise<boolean> {
    const result = await this.pool.query(
      `UPDATE development_plans SET content = $2, actions_total = $3, actions_done = $4, next_due_on = $5,
         updated_at = now()
       WHERE id = $1 AND status IN ('to_approve', 'active')`,
      [id, content, progress.total, progress.done, progress.nextDueOn],
    )
    return (result.rowCount ?? 0) > 0
  }

  async markLeaderNotified(id: string): Promise<boolean> {
    const result = await this.pool.query(
      'UPDATE development_plans SET leader_notified_at = now() WHERE id = $1 AND leader_notified_at IS NULL',
      [id],
    )
    return (result.rowCount ?? 0) > 0
  }

  async approve(id: string, approvedBy: string, nextCheckInOn: string): Promise<boolean> {
    const result = await this.pool.query(
      `UPDATE development_plans SET status = 'active', approved_by = $2, approved_at = now(),
         next_check_in_on = $3, updated_at = now()
       WHERE id = $1 AND status = 'to_approve'`,
      [id, approvedBy, nextCheckInOn],
    )
    return (result.rowCount ?? 0) > 0
  }

  async checkedIn(id: string, nextCheckInOn: string, previous: string | null): Promise<boolean> {
    const result = await this.pool.query(
      `UPDATE development_plans SET last_check_in_at = now(), next_check_in_on = $2
       WHERE id = $1 AND status = 'active' AND next_check_in_on IS NOT DISTINCT FROM $3`,
      [id, nextCheckInOn, previous],
    )
    return (result.rowCount ?? 0) > 0
  }

  async close(id: string, closedBy: string): Promise<boolean> {
    const result = await this.pool.query(
      `UPDATE development_plans SET status = 'closed', closed_by = $2, closed_at = now(), updated_at = now()
       WHERE id = $1 AND status <> 'closed'`,
      [id, closedBy],
    )
    return (result.rowCount ?? 0) > 0
  }
}
