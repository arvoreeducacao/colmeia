import type { Pool } from '../db/pool.js'

export const feedbackStatuses = [
  'pending',
  'asked',
  'confirming',
  'delivered',
  'discarded',
  'unreachable',
] as const
export type FeedbackStatus = (typeof feedbackStatuses)[number]

export type FeedbackRow = {
  id: string
  receiverId: string
  giverId: string
  startedBy: string
  topic: string | null
  status: FeedbackStatus
  draft: string | null
  content: string | null
  sharedWithLeader: boolean
  createdAt: string
  askedAt: string | null
  deliveredAt: string | null
}

type Db = {
  id: string
  receiver_id: string
  giver_id: string
  started_by: string
  topic: string | null
  status: FeedbackStatus
  draft: string | null
  content: string | null
  shared_with_leader: boolean
  created_at: Date
  asked_at: Date | null
  delivered_at: Date | null
}

const columns =
  'id, receiver_id, giver_id, started_by, topic, status, draft, content, shared_with_leader, created_at, asked_at, delivered_at'

const fromRow = (row: Db): FeedbackRow => ({
  id: row.id,
  receiverId: row.receiver_id,
  giverId: row.giver_id,
  startedBy: row.started_by,
  topic: row.topic,
  status: row.status,
  draft: row.draft,
  content: row.content,
  sharedWithLeader: row.shared_with_leader,
  createdAt: row.created_at.toISOString(),
  askedAt: row.asked_at?.toISOString() ?? null,
  deliveredAt: row.delivered_at?.toISOString() ?? null,
})

export type FeedbackPatch = Partial<{
  status: FeedbackStatus
  draft: string | null
  content: string | null
  askedAt: Date
  deliveredAt: Date
  discardedAt: Date | null
}>

export class PeerFeedbackStore {
  constructor(private readonly pool: Pool) {}

  async create(input: {
    id: string
    receiverId: string
    giverId: string
    startedBy: string
    topic: string | null
    status: FeedbackStatus
  }): Promise<FeedbackRow> {
    const { rows } = await this.pool.query<Db>(
      `INSERT INTO peer_feedbacks (id, receiver_id, giver_id, started_by, topic, status, asked_at)
       VALUES ($1, $2, $3, $4, $5, $6, CASE WHEN $6 = 'asked' THEN now() END) RETURNING ${columns}`,
      [input.id, input.receiverId, input.giverId, input.startedBy, input.topic, input.status],
    )
    return fromRow(rows[0] as Db)
  }

  async get(id: string): Promise<FeedbackRow | undefined> {
    const { rows } = await this.pool.query<Db>(`SELECT ${columns} FROM peer_feedbacks WHERE id = $1`, [id])
    return rows[0] ? fromRow(rows[0]) : undefined
  }

  async ofPerson(personId: string): Promise<FeedbackRow[]> {
    const { rows } = await this.pool.query<Db>(
      `SELECT ${columns} FROM peer_feedbacks WHERE receiver_id = $1 OR giver_id = $1 ORDER BY created_at DESC LIMIT 200`,
      [personId],
    )
    return rows.map(fromRow)
  }

  async sharedOf(receiverIds: readonly string[]): Promise<FeedbackRow[]> {
    if (receiverIds.length === 0) return []
    const { rows } = await this.pool.query<Db>(
      `SELECT ${columns} FROM peer_feedbacks
       WHERE receiver_id = ANY($1) AND status = 'delivered' AND shared_with_leader
       ORDER BY delivered_at DESC LIMIT 200`,
      [receiverIds],
    )
    return rows.map(fromRow)
  }

  async countShared(receiverId: string, since: string): Promise<number> {
    const { rows } = await this.pool.query<{ count: string }>(
      `SELECT count(*) AS count FROM peer_feedbacks
       WHERE receiver_id = $1 AND status = 'delivered' AND shared_with_leader AND delivered_at >= $2`,
      [receiverId, since],
    )
    return Number(rows[0]?.count ?? 0)
  }

  async pending(limit: number): Promise<FeedbackRow[]> {
    const { rows } = await this.pool.query<Db>(
      `SELECT ${columns} FROM peer_feedbacks WHERE status = 'pending' ORDER BY created_at LIMIT $1`,
      [limit],
    )
    return rows.map(fromRow)
  }

  async openBetween(receiverId: string, giverId: string): Promise<FeedbackRow | undefined> {
    const { rows } = await this.pool.query<Db>(
      `SELECT ${columns} FROM peer_feedbacks
       WHERE receiver_id = $1 AND giver_id = $2 AND status IN ('pending', 'asked', 'confirming')
       ORDER BY created_at DESC LIMIT 1`,
      [receiverId, giverId],
    )
    return rows[0] ? fromRow(rows[0]) : undefined
  }

  async move(id: string, from: readonly FeedbackStatus[], patch: FeedbackPatch): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      `UPDATE peer_feedbacks SET
         status = COALESCE($3, status),
         draft = CASE WHEN $4 THEN $5 ELSE draft END,
         content = CASE WHEN $6 THEN $7 ELSE content END,
         asked_at = COALESCE($8, asked_at),
         delivered_at = COALESCE($9, delivered_at),
         discarded_at = CASE WHEN $10 THEN $11::timestamptz ELSE discarded_at END
       WHERE id = $1 AND status = ANY($2)`,
      [
        id,
        from,
        patch.status ?? null,
        'draft' in patch,
        patch.draft ?? null,
        'content' in patch,
        patch.content ?? null,
        patch.askedAt ?? null,
        patch.deliveredAt ?? null,
        'discardedAt' in patch,
        patch.discardedAt ?? null,
      ],
    )
    return (rowCount ?? 0) > 0
  }

  async eraseDiscarded(before: Date): Promise<number> {
    const { rowCount } = await this.pool.query(
      `UPDATE peer_feedbacks SET content = NULL, draft = NULL
       WHERE status = 'discarded' AND discarded_at < $1 AND (content IS NOT NULL OR draft IS NOT NULL)`,
      [before],
    )
    return rowCount ?? 0
  }

  async share(id: string, receiverId: string, shared: boolean): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      `UPDATE peer_feedbacks SET shared_with_leader = $3 WHERE id = $1 AND receiver_id = $2 AND status = 'delivered'`,
      [id, receiverId, shared],
    )
    return (rowCount ?? 0) > 0
  }

  async suggestedAt(personId: string): Promise<string | null> {
    const { rows } = await this.pool.query<{ suggested_at: Date }>(
      'SELECT suggested_at FROM peer_feedback_suggestions WHERE person_id = $1',
      [personId],
    )
    return rows[0]?.suggested_at.toISOString() ?? null
  }

  async markSuggested(personId: string, at: Date): Promise<void> {
    await this.pool.query(
      `INSERT INTO peer_feedback_suggestions (person_id, suggested_at) VALUES ($1, $2)
       ON CONFLICT (person_id) DO UPDATE SET suggested_at = $2`,
      [personId, at],
    )
  }
}
