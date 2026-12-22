import { randomUUID } from 'node:crypto'
import type { Pool, PoolClient } from '../db/pool.js'

export const ADMINS_NEEDED = 2
export const ADMINS_AFTER_DAYS = 7

export type RequestKind = 'recipient' | 'recovery_holder'

export type RecipientRequest = {
  id: string
  kind: RequestKind
  personId: string
  requestedBy: string
  createdAt: string
  approvals: string[]
}

type RequestRecord = {
  id: string
  kind: RequestKind
  person_id: string
  requested_by: string
  created_at: Date
  approvals: string[]
}

const OPEN_REQUESTS = `SELECT r.id, r.kind, r.person_id, r.requested_by, r.created_at,
  ARRAY(SELECT a.admin_id FROM listening_recipient_approvals a WHERE a.request_id = r.id
        ORDER BY a.approved_at, a.admin_id) AS approvals
  FROM listening_recipient_requests r WHERE r.status = 'open'`

const fromRecord = (row: RequestRecord): RecipientRequest => ({
  id: row.id,
  kind: row.kind,
  personId: row.person_id,
  requestedBy: row.requested_by,
  createdAt: row.created_at.toISOString(),
  approvals: row.approvals,
})

export const adminsFrom = (request: Pick<RecipientRequest, 'createdAt'>): Date =>
  new Date(Date.parse(request.createdAt) + ADMINS_AFTER_DAYS * 24 * 60 * 60 * 1000)

export class RecipientRequests {
  constructor(private readonly pool: Pool) {}

  async open(): Promise<RecipientRequest[]> {
    const { rows } = await this.pool.query<RequestRecord>(`${OPEN_REQUESTS} ORDER BY r.created_at, r.id`)
    return rows.map(fromRecord)
  }

  async find(id: string): Promise<RecipientRequest | undefined> {
    const { rows } = await this.pool.query<RequestRecord>(`${OPEN_REQUESTS} AND r.id = $1`, [id])
    return rows[0] ? fromRecord(rows[0]) : undefined
  }

  async create(kind: RequestKind, personId: string, requestedBy: string, at: Date): Promise<boolean> {
    const result = await this.pool.query(
      `INSERT INTO listening_recipient_requests (id, kind, person_id, requested_by, created_at)
       VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING`,
      [randomUUID(), kind, personId, requestedBy, at],
    )
    return (result.rowCount ?? 0) > 0
  }

  async close(
    id: string,
    status: 'approved' | 'refused' | 'cancelled',
    closedBy: string,
    at: Date,
  ): Promise<boolean> {
    return this.closeWith(this.pool, id, status, closedBy, at)
  }

  async approveAsAdmin(
    id: string,
    adminId: string,
    admins: readonly string[],
    at: Date,
  ): Promise<{ approvals: string[]; approved: boolean } | null> {
    const client = await this.pool.connect()
    try {
      await client.query('BEGIN')
      const locked = await client.query(
        `SELECT 1 FROM listening_recipient_requests WHERE id = $1 AND status = 'open' FOR UPDATE`,
        [id],
      )
      if (!locked.rowCount) {
        await client.query('ROLLBACK')
        return null
      }
      await client.query(
        `INSERT INTO listening_recipient_approvals (request_id, admin_id, approved_at)
         VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
        [id, adminId, at],
      )
      const { rows } = await client.query<{ admin_id: string }>(
        `SELECT admin_id FROM listening_recipient_approvals
         WHERE request_id = $1 AND admin_id = ANY($2) ORDER BY approved_at, admin_id`,
        [id, admins],
      )
      const approvals = rows.map((row) => row.admin_id)
      const approved = approvals.length >= ADMINS_NEEDED
      if (approved) await this.closeWith(client, id, 'approved', adminId, at)
      await client.query('COMMIT')
      return { approvals, approved }
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }
  }

  private async closeWith(
    client: Pool | PoolClient,
    id: string,
    status: string,
    closedBy: string,
    at: Date,
  ): Promise<boolean> {
    const result = await client.query(
      `UPDATE listening_recipient_requests SET status = $2, closed_by = $3, closed_at = $4
       WHERE id = $1 AND status = 'open'`,
      [id, status, closedBy, at],
    )
    return (result.rowCount ?? 0) > 0
  }
}
