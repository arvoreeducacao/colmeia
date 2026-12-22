import { randomUUID } from 'node:crypto'
import type { Pool } from '../../db/pool.js'

export type CodingAction =
  | 'challenge_added'
  | 'challenge_imported'
  | 'challenge_changed'
  | 'challenge_published'
  | 'challenge_unpublished'
  | 'challenge_archived'
  | 'kit_saved'

export type SessionAction = 'extend' | 'cut_ai' | 'end' | 'browser_release' | 'decision'

export type ActivityEntry = {
  id: string
  at: string
  actorName: string | null
  action: CodingAction | SessionAction
  target: string | null
  sessionId: string | null
}

const MAX_ENTRIES = 500

export class CodingActivity {
  constructor(private readonly pool: Pool) {}

  async record(actorId: string, action: CodingAction, target: string | null = null): Promise<void> {
    await this.pool.query(
      'INSERT INTO recruiting_coding_activity (id, actor_id, action, target) VALUES ($1, $2, $3, $4)',
      [randomUUID(), actorId, action, target],
    )
  }

  async list(): Promise<ActivityEntry[]> {
    const { rows } = await this.pool.query<{
      id: string
      at: Date
      actor_name: string | null
      action: ActivityEntry['action']
      target: string | null
      session_id: string | null
    }>(
      `SELECT done.*, p.name AS actor_name FROM (
         SELECT id::text, created_at AS at, actor_id, action, target, NULL::uuid AS session_id
         FROM recruiting_coding_activity
         UNION ALL
         SELECT e.id::text, e.created_at, e.actor_id, e.kind, coalesce(a.contact_name, c.name), e.session_id
         FROM recruiting_coding_events e
         JOIN recruiting_coding_sessions s ON s.id = e.session_id
         JOIN recruiting_trials t ON t.id = s.trial_id
         JOIN recruiting_applications a ON a.id = t.application_id
         JOIN recruiting_candidates c ON c.id = a.candidate_id
         WHERE e.actor_id IS NOT NULL AND e.kind IN ('extend', 'cut_ai', 'end', 'browser_release')
         UNION ALL
         SELECT s.id || '-decision', s.decided_at, s.decided_by, 'decision', coalesce(a.contact_name, c.name), s.id
         FROM recruiting_coding_sessions s
         JOIN recruiting_trials t ON t.id = s.trial_id
         JOIN recruiting_applications a ON a.id = t.application_id
         JOIN recruiting_candidates c ON c.id = a.candidate_id
         WHERE s.decided_at IS NOT NULL AND s.decided_by IS NOT NULL
       ) done
       LEFT JOIN people p ON p.id = done.actor_id
       ORDER BY done.at DESC, done.id
       LIMIT $1`,
      [MAX_ENTRIES],
    )
    return rows.map((row) => ({
      id: row.id,
      at: row.at.toISOString(),
      actorName: row.actor_name,
      action: row.action,
      target: row.target,
      sessionId: row.session_id,
    }))
  }
}
