import { createHash, randomBytes } from 'node:crypto'
import type { GrantedRole } from '../config.js'
import type { Role, Viewer } from '../core/types.js'
import type { Pool } from '../db/pool.js'

export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000
export const SENSITIVE_SESSION_TTL_MS = 12 * 60 * 60 * 1000

const sensitiveRoles: ReadonlySet<Role> = new Set(['people_team', 'payroll', 'listening_recipient', 'admin'])

export type SessionOptions = { sensitiveTtlMs?: number; earlyAccess?: ReadonlySet<string> }

const listedRoles: readonly GrantedRole[] = ['people_team', 'payroll', 'admin']

const hashOf = (token: string) => createHash('sha256').update(token).digest('base64url')

export class SessionStore {
  constructor(
    private readonly pool: Pool,
    private readonly now: () => number = Date.now,
    private readonly options: SessionOptions = {},
  ) {}

  private outlivesRoles(expiresAt: Date, roles: readonly Role[]): boolean {
    const limit = this.options.sensitiveTtlMs
    if (limit === undefined || !roles.some((role) => sensitiveRoles.has(role))) return false
    return this.now() - (expiresAt.getTime() - SESSION_TTL_MS) >= limit
  }

  admits(email: string, roles: readonly Role[]): boolean {
    const early = this.options.earlyAccess
    return !early || early.has(email.toLowerCase()) || roles.some((role) => sensitiveRoles.has(role))
  }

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

  async viewer(token: string | undefined, options: { training?: boolean } = {}): Promise<Viewer | undefined> {
    if (!token) return undefined
    const { rows } = await this.pool.query<{
      person_id: string
      work_email: string
      roles: Role[] | null
      expires_at: Date
    }>(
      `SELECT s.person_id, s.expires_at, p.work_email, array_remove(array_agg(r.role), NULL) AS roles
       FROM sessions s
       JOIN people p ON p.id = s.person_id AND p.status <> 'offboarded'
       LEFT JOIN person_roles r ON r.person_id = s.person_id
       WHERE s.token_hash = $1 AND s.expires_at > $2
       GROUP BY s.person_id, s.expires_at, p.work_email`,
      [hashOf(token), new Date(this.now())],
    )
    const row = rows[0]
    if (!row || this.outlivesRoles(row.expires_at, row.roles ?? [])) return undefined
    const viewer: Viewer = { personId: row.person_id, roles: ['employee', ...(row.roles ?? [])] }
    if (this.admits(row.work_email, viewer.roles)) return viewer
    return options.training ? { ...viewer, trainingOnly: true } : undefined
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

  async admittedViewerOf(personId: string): Promise<Viewer | undefined> {
    const viewer = await this.viewerOf(personId)
    if (!viewer || !this.options.earlyAccess) return viewer
    const { rows } = await this.pool.query<{ work_email: string }>(
      'SELECT work_email FROM people WHERE id = $1',
      [personId],
    )
    return rows[0] && this.admits(rows[0].work_email, viewer.roles) ? viewer : undefined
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

  async endUnlistedRoles(
    roleGrants: Record<string, readonly GrantedRole[]>,
    personId?: string,
  ): Promise<number> {
    const listed = Object.entries(roleGrants).flatMap(([email, roles]) =>
      roles.map((role) => ({ email: email.toLowerCase(), role })),
    )
    if (listed.length === 0) return 0
    const result = await this.pool.query(
      `DELETE FROM person_roles r USING people p
       WHERE p.id = r.person_id
         AND r.role = ANY ($1::text[])
         AND ($2::uuid IS NULL OR r.person_id = $2)
         AND NOT EXISTS (
           SELECT 1 FROM unnest($3::text[], $4::text[]) AS listed (email, role)
           WHERE listed.email = lower(p.work_email) AND listed.role = r.role
         )`,
      [listedRoles, personId ?? null, listed.map((entry) => entry.email), listed.map((entry) => entry.role)],
    )
    return result.rowCount ?? 0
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
