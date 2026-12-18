import { createHash, randomBytes } from 'node:crypto'
import type { Role, Viewer } from '../core/types.js'
import type { Pool } from '../db/pool.js'

export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000
export const PASSKEY_STEP_UP_TTL_MS = 15 * 60 * 1000

export const hashOf = (token: string) => createHash('sha256').update(token).digest('base64url')

export class SessionStore {
  constructor(
    private readonly pool: Pool,
    private readonly now: () => number = Date.now,
  ) {}

  async create(personId: string): Promise<{ token: string; expiresAt: Date }> {
    const token = randomBytes(32).toString('base64url')
    const expiresAt = new Date(this.now() + SESSION_TTL_MS)
    await this.pool.query('INSERT INTO sessions (token_hash, person_id, expires_at) VALUES ($1, $2, $3)', [
      hashOf(token),
      personId,
      expiresAt,
    ])
    return { token, expiresAt }
  }

  async viewer(token: string | undefined): Promise<Viewer | undefined> {
    if (!token) return undefined
    const { rows } = await this.pool.query<{ person_id: string; roles: Role[] | null }>(
      `SELECT s.person_id, array_remove(array_agg(r.role), NULL) AS roles
       FROM sessions s
       JOIN people p ON p.id = s.person_id AND p.status <> 'offboarded'
       LEFT JOIN person_roles r ON r.person_id = s.person_id
       WHERE s.token_hash = $1 AND s.expires_at > $2
       GROUP BY s.person_id`,
      [hashOf(token), new Date(this.now())],
    )
    const row = rows[0]
    if (!row) return undefined
    return { personId: row.person_id, roles: ['employee', ...(row.roles ?? [])] }
  }

  async markPasskeyVerified(token: string | undefined): Promise<boolean> {
    if (!token) return false
    const result = await this.pool.query(
      'UPDATE sessions SET passkey_verified_at = $2 WHERE token_hash = $1 AND expires_at > $2',
      [hashOf(token), new Date(this.now())],
    )
    return (result.rowCount ?? 0) > 0
  }

  async hasFreshPasskey(token: string | undefined): Promise<boolean> {
    if (!token) return false
    const { rows } = await this.pool.query<{ fresh: boolean }>(
      `SELECT passkey_verified_at IS NOT NULL AND passkey_verified_at > $2 AS fresh
       FROM sessions WHERE token_hash = $1 AND expires_at > $3`,
      [hashOf(token), new Date(this.now() - PASSKEY_STEP_UP_TTL_MS), new Date(this.now())],
    )
    return rows[0]?.fresh === true
  }

  async viewerOf(personId: string): Promise<Viewer | undefined> {
    const { rows } = await this.pool.query<{ person_id: string; roles: Role[] | null }>(
      `SELECT p.id AS person_id, array_remove(array_agg(r.role), NULL) AS roles
       FROM people p LEFT JOIN person_roles r ON r.person_id = p.id
       WHERE p.id = $1 AND p.status <> 'offboarded'
       GROUP BY p.id`,
      [personId],
    )
    const row = rows[0]
    if (!row) return undefined
    return { personId: row.person_id, roles: ['employee', ...(row.roles ?? [])] }
  }

  async revoke(token: string | undefined): Promise<void> {
    if (!token) return
    await this.pool.query('DELETE FROM sessions WHERE token_hash = $1', [hashOf(token)])
  }

  async revokeAll(personId: string): Promise<void> {
    await this.pool.query('DELETE FROM sessions WHERE person_id = $1', [personId])
  }

  async grantRole(personId: string, role: Exclude<Role, 'employee'>): Promise<boolean> {
    const result = await this.pool.query(
      'INSERT INTO person_roles (person_id, role) VALUES ($1, $2) ON CONFLICT DO NOTHING',
      [personId, role],
    )
    return (result.rowCount ?? 0) > 0
  }

  async revokeRole(personId: string, role: Exclude<Role, 'employee'>): Promise<boolean> {
    const result = await this.pool.query('DELETE FROM person_roles WHERE person_id = $1 AND role = $2', [
      personId,
      role,
    ])
    return (result.rowCount ?? 0) > 0
  }

  async holders(role: Exclude<Role, 'employee'>): Promise<string[]> {
    const { rows } = await this.pool.query<{ person_id: string }>(
      `SELECT r.person_id FROM person_roles r JOIN people p ON p.id = r.person_id AND p.status <> 'offboarded'
       WHERE r.role = $1 ORDER BY r.person_id`,
      [role],
    )
    return rows.map((row) => row.person_id)
  }
}
