import type { Pool } from '../db/pool.js'
import type {
  AlertReason,
  AlertStatus,
  Confidence,
  EvidenceRef,
  GoalStatus,
  GoalText,
  GoalUpdateInput,
} from './model.js'

export type CycleRow = {
  id: string
  name: string
  startsOn: string
  endsOn: string
  status: 'open' | 'closed'
  updateEveryDays: number
  openedBy: string | null
  openedAt: string
  closedAt: string | null
}

export type GoalRow = {
  id: string
  cycleId: string
  teamId: string | null
  personId: string | null
  ownerId: string
  approverId: string | null
  status: GoalStatus
  title: string
  measure: string
  why: string
  evidence: EvidenceRef[]
  written: GoalText | null
  developmentPlanId: string | null
  progress: number
  confidence: Confidence | null
  note: string | null
  draftAttempts: number
  draftedAt: string | null
  leaderNotifiedAt: string | null
  nextUpdateOn: string | null
  askedAt: string | null
  missedUpdates: number
  lastUpdateAt: string | null
  approvedBy: string | null
  approvedAt: string | null
  createdAt: string
}

export type UpdateRow = {
  id: string
  goalId: string
  authorId: string | null
  progress: number
  confidence: Confidence
  comment: string
  createdAt: string
}

export type AlertRow = {
  id: string
  goalId: string
  leaderId: string
  reason: AlertReason
  message: string
  status: AlertStatus
  sent: boolean
  decidedBy: string | null
  decidedAt: string | null
  createdAt: string
}

const iso = (value: Date | null) => (value ? value.toISOString() : null)
const day = (value: Date | string | null): string | null =>
  value === null ? null : typeof value === 'string' ? value.slice(0, 10) : value.toISOString().slice(0, 10)

type Db = Record<string, unknown>

const cycleFrom = (row: Db): CycleRow => ({
  id: row.id as string,
  name: row.name as string,
  startsOn: day(row.starts_on as string) as string,
  endsOn: day(row.ends_on as string) as string,
  status: row.status as CycleRow['status'],
  updateEveryDays: row.update_every_days as number,
  openedBy: row.opened_by as string | null,
  openedAt: (row.opened_at as Date).toISOString(),
  closedAt: iso(row.closed_at as Date | null),
})

const goalFrom = (row: Db): GoalRow => ({
  id: row.id as string,
  cycleId: row.cycle_id as string,
  teamId: row.team_id as string | null,
  personId: row.person_id as string | null,
  ownerId: row.owner_id as string,
  approverId: row.approver_id as string | null,
  status: row.status as GoalStatus,
  title: row.title as string,
  measure: row.measure as string,
  why: row.why as string,
  evidence: row.evidence as EvidenceRef[],
  written: row.written as GoalText | null,
  developmentPlanId: row.development_plan_id as string | null,
  progress: row.progress as number,
  confidence: row.confidence as Confidence | null,
  note: row.note as string | null,
  draftAttempts: row.draft_attempts as number,
  draftedAt: iso(row.drafted_at as Date | null),
  leaderNotifiedAt: iso(row.leader_notified_at as Date | null),
  nextUpdateOn: day(row.next_update_on as string | null),
  askedAt: iso(row.asked_at as Date | null),
  missedUpdates: row.missed_updates as number,
  lastUpdateAt: iso(row.last_update_at as Date | null),
  approvedBy: row.approved_by as string | null,
  approvedAt: iso(row.approved_at as Date | null),
  createdAt: (row.created_at as Date).toISOString(),
})

const updateFrom = (row: Db): UpdateRow => ({
  id: row.id as string,
  goalId: row.goal_id as string,
  authorId: row.author_id as string | null,
  progress: row.progress as number,
  confidence: row.confidence as Confidence,
  comment: row.comment as string,
  createdAt: (row.created_at as Date).toISOString(),
})

const alertFrom = (row: Db): AlertRow => ({
  id: row.id as string,
  goalId: row.goal_id as string,
  leaderId: row.leader_id as string,
  reason: row.reason as AlertReason,
  message: row.message as string,
  status: row.status as AlertStatus,
  sent: row.sent as boolean,
  decidedBy: row.decided_by as string | null,
  decidedAt: iso(row.decided_at as Date | null),
  createdAt: (row.created_at as Date).toISOString(),
})

export type NewGoal = {
  id: string
  cycleId: string
  teamId: string | null
  personId: string | null
  ownerId: string
  approverId: string | null
  status: 'drafting' | 'to_approve' | 'active'
  text: GoalText
  developmentPlanId: string | null
  nextUpdateOn: string | null
  approvedBy: string | null
  createdBy: string | null
}

const isUniqueViolation = (error: unknown) =>
  typeof error === 'object' && error !== null && (error as { code?: string }).code === '23505'

export class GoalStore {
  constructor(private readonly pool: Pool) {}

  async openCycle(input: {
    id: string
    name: string
    startsOn: string
    endsOn: string
    openedBy: string
  }): Promise<CycleRow | undefined> {
    try {
      const { rows } = await this.pool.query(
        `INSERT INTO goal_cycles (id, name, starts_on, ends_on, status, opened_by)
         VALUES ($1, $2, $3, $4, 'open', $5) RETURNING *`,
        [input.id, input.name, input.startsOn, input.endsOn, input.openedBy],
      )
      return rows[0] ? cycleFrom(rows[0]) : undefined
    } catch (error) {
      if (isUniqueViolation(error)) return undefined
      throw error
    }
  }

  async openCycleRow(): Promise<CycleRow | undefined> {
    const { rows } = await this.pool.query(`SELECT * FROM goal_cycles WHERE status = 'open'`)
    return rows[0] ? cycleFrom(rows[0]) : undefined
  }

  async cycle(id: string): Promise<CycleRow | undefined> {
    const { rows } = await this.pool.query('SELECT * FROM goal_cycles WHERE id = $1', [id])
    return rows[0] ? cycleFrom(rows[0]) : undefined
  }

  async lastClosedCycle(): Promise<CycleRow | undefined> {
    const { rows } = await this.pool.query(
      `SELECT * FROM goal_cycles WHERE status = 'closed' ORDER BY ends_on DESC, closed_at DESC LIMIT 1`,
    )
    return rows[0] ? cycleFrom(rows[0]) : undefined
  }

  async closeCycle(id: string, by: string): Promise<boolean> {
    const client = await this.pool.connect()
    try {
      await client.query('BEGIN')
      const { rowCount } = await client.query(
        `UPDATE goal_cycles SET status = 'closed', closed_by = $2, closed_at = now()
         WHERE id = $1 AND status = 'open'`,
        [id, by],
      )
      if (rowCount) {
        await client.query(
          `UPDATE goals SET status = 'dropped', updated_at = now()
           WHERE cycle_id = $1 AND status IN ('drafting', 'to_approve')`,
          [id],
        )
        await client.query(
          `UPDATE goal_alerts SET status = 'dismissed', decided_by = $2, decided_at = now()
           WHERE status = 'proposed' AND goal_id IN (SELECT id FROM goals WHERE cycle_id = $1)`,
          [id, by],
        )
      }
      await client.query('COMMIT')
      return (rowCount ?? 0) > 0
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }
  }

  async createGoal(goal: NewGoal): Promise<GoalRow> {
    const { rows } = await this.pool.query(
      `INSERT INTO goals (id, cycle_id, team_id, person_id, owner_id, approver_id, status, title, measure, why,
         development_plan_id, next_update_on, approved_by, approved_at, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13,
         CASE WHEN $13::uuid IS NULL THEN NULL ELSE now() END, $14)
       RETURNING *`,
      [
        goal.id,
        goal.cycleId,
        goal.teamId,
        goal.personId,
        goal.ownerId,
        goal.approverId,
        goal.status,
        goal.text.title,
        goal.text.measure,
        goal.text.why,
        goal.developmentPlanId,
        goal.nextUpdateOn,
        goal.approvedBy,
        goal.createdBy,
      ],
    )
    return goalFrom(rows[0] as Db)
  }

  async createDrafted(goal: NewGoal, evidence: EvidenceRef[], written: GoalText | null): Promise<GoalRow> {
    const created = await this.createGoal(goal)
    const { rows } = await this.pool.query(
      `UPDATE goals SET evidence = $2, written = $3, drafted_at = now() WHERE id = $1 RETURNING *`,
      [created.id, JSON.stringify(evidence), written ? JSON.stringify(written) : null],
    )
    return goalFrom(rows[0] as Db)
  }

  async goal(id: string): Promise<GoalRow | undefined> {
    const { rows } = await this.pool.query('SELECT * FROM goals WHERE id = $1', [id])
    return rows[0] ? goalFrom(rows[0]) : undefined
  }

  async goalsOfCycle(cycleId: string): Promise<GoalRow[]> {
    const { rows } = await this.pool.query(
      'SELECT * FROM goals WHERE cycle_id = $1 ORDER BY created_at, id',
      [cycleId],
    )
    return rows.map(goalFrom)
  }

  async ofPerson(personId: string, from: string, to: string): Promise<(GoalRow & { cycle: CycleRow })[]> {
    const { rows } = await this.pool.query(
      `SELECT g.*, row_to_json(c.*) AS cycle_json FROM goals g JOIN goal_cycles c ON c.id = g.cycle_id
       WHERE (g.person_id = $1 OR (g.team_id IS NOT NULL AND g.owner_id = $1))
         AND g.status IN ('active', 'done', 'dropped')
         AND c.starts_on <= $3 AND c.ends_on >= $2
       ORDER BY c.starts_on, g.created_at`,
      [personId, from, to],
    )
    return rows.map((row) => {
      const cycle = row.cycle_json as Db
      return {
        ...goalFrom(row),
        cycle: cycleFrom({
          ...cycle,
          opened_at: new Date(cycle.opened_at as string),
          closed_at: cycle.closed_at ? new Date(cycle.closed_at as string) : null,
        }),
      }
    })
  }

  async drafting(limit: number): Promise<GoalRow[]> {
    const { rows } = await this.pool.query(
      `SELECT * FROM goals WHERE status = 'drafting' ORDER BY created_at, id LIMIT $1`,
      [limit],
    )
    return rows.map(goalFrom)
  }

  async countDraftAttempt(id: string): Promise<number> {
    const { rows } = await this.pool.query<{ draft_attempts: number }>(
      'UPDATE goals SET draft_attempts = draft_attempts + 1 WHERE id = $1 RETURNING draft_attempts',
      [id],
    )
    return rows[0]?.draft_attempts ?? 0
  }

  async saveDraft(
    id: string,
    text: GoalText,
    evidence: EvidenceRef[],
    written: GoalText | null,
  ): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      `UPDATE goals SET status = 'to_approve', title = $2, measure = $3, why = $4, evidence = $5, written = $6,
         drafted_at = now(), updated_at = now()
       WHERE id = $1 AND status = 'drafting'`,
      [
        id,
        text.title,
        text.measure,
        text.why,
        JSON.stringify(evidence),
        written ? JSON.stringify(written) : null,
      ],
    )
    return (rowCount ?? 0) > 0
  }

  async toNotify(): Promise<{ approverId: string; teamId: string; cycleId: string }[]> {
    const { rows } = await this.pool.query<{ approver_id: string; team_id: string; cycle_id: string }>(
      `SELECT DISTINCT g.approver_id, g.team_id, g.cycle_id FROM goals g
       JOIN goal_cycles c ON c.id = g.cycle_id AND c.status = 'open'
       WHERE g.team_id IS NOT NULL AND g.approver_id IS NOT NULL AND g.leader_notified_at IS NULL
       GROUP BY g.approver_id, g.team_id, g.cycle_id
       HAVING bool_and(g.status <> 'drafting') AND bool_or(g.status = 'to_approve')`,
    )
    return rows.map((row) => ({ approverId: row.approver_id, teamId: row.team_id, cycleId: row.cycle_id }))
  }

  async markTeamNotified(cycleId: string, teamId: string): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      `UPDATE goals SET leader_notified_at = now()
       WHERE cycle_id = $1 AND team_id = $2 AND leader_notified_at IS NULL`,
      [cycleId, teamId],
    )
    return (rowCount ?? 0) > 0
  }

  async saveText(id: string, text: GoalText): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      `UPDATE goals SET title = $2, measure = $3, why = $4, updated_at = now()
       WHERE id = $1 AND status IN ('to_approve', 'active')`,
      [id, text.title, text.measure, text.why],
    )
    return (rowCount ?? 0) > 0
  }

  async approve(id: string, by: string, nextUpdateOn: string): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      `UPDATE goals SET status = 'active', approved_by = $2, approved_at = now(), next_update_on = $3,
         updated_at = now()
       WHERE id = $1 AND status = 'to_approve'`,
      [id, by, nextUpdateOn],
    )
    return (rowCount ?? 0) > 0
  }

  async finish(id: string, status: 'done' | 'dropped'): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      `UPDATE goals SET status = $2, next_update_on = NULL, updated_at = now()
       WHERE id = $1 AND status IN ('to_approve', 'active')`,
      [id, status],
    )
    if (rowCount)
      await this.pool.query(
        `UPDATE goal_alerts SET status = 'dismissed', decided_at = now() WHERE goal_id = $1 AND status = 'proposed'`,
        [id],
      )
    return (rowCount ?? 0) > 0
  }

  async dueForUpdate(today: string): Promise<GoalRow[]> {
    const { rows } = await this.pool.query(
      `SELECT g.* FROM goals g JOIN goal_cycles c ON c.id = g.cycle_id AND c.status = 'open'
       WHERE g.status = 'active' AND g.next_update_on <= $1 AND c.ends_on >= $1
       ORDER BY g.next_update_on, g.id`,
      [today],
    )
    return rows.map(goalFrom)
  }

  async asked(id: string, nextUpdateOn: string, previous: string | null): Promise<GoalRow | undefined> {
    const { rows } = await this.pool.query(
      `UPDATE goals SET asked_at = now(), next_update_on = $2,
         missed_updates = CASE WHEN asked_at IS NOT NULL AND (last_update_at IS NULL OR last_update_at < asked_at)
           THEN missed_updates + 1 ELSE missed_updates END
       WHERE id = $1 AND status = 'active' AND next_update_on IS NOT DISTINCT FROM $3
       RETURNING *`,
      [id, nextUpdateOn, previous],
    )
    return rows[0] ? goalFrom(rows[0]) : undefined
  }

  async recordUpdate(input: {
    id: string
    goalId: string
    authorId: string
    update: GoalUpdateInput
    note: string
    nextUpdateOn: string
  }): Promise<GoalRow | undefined> {
    const client = await this.pool.connect()
    try {
      await client.query('BEGIN')
      const { rows } = await client.query(
        `UPDATE goals SET progress = $2, confidence = $3, note = $4, missed_updates = 0, last_update_at = now(),
           next_update_on = $5, updated_at = now()
         WHERE id = $1 AND status = 'active' RETURNING *`,
        [input.goalId, input.update.progress, input.update.confidence, input.note, input.nextUpdateOn],
      )
      if (rows[0])
        await client.query(
          `INSERT INTO goal_updates (id, goal_id, author_id, progress, confidence, comment)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [
            input.id,
            input.goalId,
            input.authorId,
            input.update.progress,
            input.update.confidence,
            input.update.comment,
          ],
        )
      await client.query('COMMIT')
      return rows[0] ? goalFrom(rows[0]) : undefined
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }
  }

  async updates(goalId: string, limit = 12): Promise<UpdateRow[]> {
    const { rows } = await this.pool.query(
      'SELECT * FROM goal_updates WHERE goal_id = $1 ORDER BY created_at DESC, id LIMIT $2',
      [goalId, limit],
    )
    return rows.map(updateFrom)
  }

  async activePlanOf(personId: string): Promise<string | null> {
    const { rows } = await this.pool.query<{ id: string }>(
      `SELECT id FROM development_plans WHERE person_id = $1 AND status = 'active' ORDER BY approved_at DESC LIMIT 1`,
      [personId],
    )
    return rows[0]?.id ?? null
  }

  async proposeAlert(input: {
    id: string
    goalId: string
    leaderId: string
    reason: AlertReason
    message: string
    quietDays: number
  }): Promise<AlertRow | undefined> {
    const { rows } = await this.pool.query(
      `INSERT INTO goal_alerts (id, goal_id, leader_id, reason, message, status)
       SELECT $1, $2, $3, $4, $5, 'proposed'
       WHERE NOT EXISTS (
         SELECT 1 FROM goal_alerts WHERE goal_id = $2
           AND (status = 'proposed' OR created_at > now() - make_interval(days => $6))
       )
       ON CONFLICT DO NOTHING
       RETURNING *`,
      [input.id, input.goalId, input.leaderId, input.reason, input.message, input.quietDays],
    )
    return rows[0] ? alertFrom(rows[0]) : undefined
  }

  async alert(id: string): Promise<AlertRow | undefined> {
    const { rows } = await this.pool.query('SELECT * FROM goal_alerts WHERE id = $1', [id])
    return rows[0] ? alertFrom(rows[0]) : undefined
  }

  async alertsOfCycle(cycleId: string): Promise<AlertRow[]> {
    const { rows } = await this.pool.query(
      `SELECT a.* FROM goal_alerts a JOIN goals g ON g.id = a.goal_id
       WHERE g.cycle_id = $1 ORDER BY a.created_at DESC, a.id`,
      [cycleId],
    )
    return rows.map(alertFrom)
  }

  async decideAlert(
    id: string,
    status: 'approved' | 'dismissed',
    by: string,
    message: string,
  ): Promise<AlertRow | undefined> {
    const { rows } = await this.pool.query(
      `UPDATE goal_alerts SET status = $2, decided_by = $3, decided_at = now(), message = $4
       WHERE id = $1 AND status = 'proposed' RETURNING *`,
      [id, status, by, message],
    )
    return rows[0] ? alertFrom(rows[0]) : undefined
  }

  async markSent(id: string): Promise<void> {
    await this.pool.query('UPDATE goal_alerts SET sent = true WHERE id = $1', [id])
  }

  async undoDismiss(id: string): Promise<AlertRow | undefined> {
    try {
      const { rows } = await this.pool.query(
        `UPDATE goal_alerts SET status = 'proposed', decided_by = NULL, decided_at = NULL
         WHERE id = $1 AND status = 'dismissed' RETURNING *`,
        [id],
      )
      return rows[0] ? alertFrom(rows[0]) : undefined
    } catch (error) {
      if (isUniqueViolation(error)) return undefined
      throw error
    }
  }
}
