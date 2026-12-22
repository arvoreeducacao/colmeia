import type { Pool } from '../db/pool.js'
import type {
  AccessPackage,
  AccessSystem,
  AccessTask,
  Grant,
  Outsider,
  OwnPackage,
  RevocationApproval,
} from './model.js'
import type { AccessRepository } from './repository.js'

type GrantRow = {
  id: string
  person_id: string
  system_id: string
  scope: string | null
  source: Grant['source']
  position_id: string | null
  status: Grant['status']
  granted_at: Date
  revoked_at: Date | null
  account_ref: string | null
}

type TaskRow = {
  id: string
  person_id: string
  system_id: string
  action: AccessTask['action']
  reason: AccessTask['reason']
  scope: string | null
  from_position_id: string | null
  status: AccessTask['status']
  state: AccessTask['state']
  error: string | null
  created_at: Date
  closed_at: Date | null
  closed_by: string | null
}

type ApprovalRow = { person_id: string; approved_by: string; approved_at: Date }

const toApproval = (row: ApprovalRow): RevocationApproval => ({
  personId: row.person_id,
  approvedBy: row.approved_by,
  approvedAt: row.approved_at.toISOString(),
})

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const toGrant = (row: GrantRow): Grant => ({
  id: row.id,
  personId: row.person_id,
  systemId: row.system_id,
  scope: row.scope,
  source: row.source,
  positionId: row.position_id,
  status: row.status,
  grantedAt: row.granted_at.toISOString(),
  revokedAt: row.revoked_at?.toISOString() ?? null,
  accountRef: row.account_ref,
})

const toTask = (row: TaskRow): AccessTask => ({
  id: row.id,
  personId: row.person_id,
  systemId: row.system_id,
  action: row.action,
  reason: row.reason,
  scope: row.scope,
  fromPositionId: row.from_position_id,
  status: row.status,
  state: row.state,
  error: row.error,
  createdAt: row.created_at.toISOString(),
  closedAt: row.closed_at?.toISOString() ?? null,
  closedBy: row.closed_by,
})

export async function writePackageItems(db: Pick<Pool, 'query'>, item: AccessPackage): Promise<void> {
  await db.query(
    'INSERT INTO access_packages (position_id) VALUES ($1) ON CONFLICT (position_id) DO NOTHING',
    [item.positionId],
  )
  await db.query('DELETE FROM access_package_items WHERE position_id = $1', [item.positionId])
  if (item.items.length === 0) return
  await db.query(
    `INSERT INTO access_package_items (position_id, sort_order, system_id, scope)
     SELECT $1, ord - 1, system_id, scope
     FROM unnest($2::text[], $3::text[]) WITH ORDINALITY AS t(system_id, scope, ord)`,
    [item.positionId, item.items.map((entry) => entry.systemId), item.items.map((entry) => entry.scope)],
  )
}

export async function writeOwnPackages(
  db: Pick<Pool, 'query'>,
  change: { personIds: readonly string[]; own: readonly OwnPackage[] },
): Promise<void> {
  await db.query('DELETE FROM access_own_packages WHERE person_id = ANY($1::uuid[])', [change.personIds])
  for (const own of change.own)
    await db.query(
      `INSERT INTO access_own_packages (person_id, position_id, items) VALUES ($1, $2, $3)
       ON CONFLICT (person_id) DO UPDATE SET position_id = EXCLUDED.position_id, items = EXCLUDED.items`,
      [
        own.personId,
        own.positionId,
        JSON.stringify(own.items.map(({ systemId, scope }) => ({ systemId, scope }))),
      ],
    )
}

export function createPostgresAccessRepository(pool: Pool): AccessRepository {
  return {
    async listSystems() {
      const { rows } = await pool.query<AccessSystem>('SELECT id, name, icon FROM access_systems ORDER BY id')
      return rows
    },

    async saveSystem(system) {
      await pool.query(
        `INSERT INTO access_systems (id, name, icon) VALUES ($1, $2, $3)
         ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, icon = EXCLUDED.icon`,
        [system.id, system.name, system.icon],
      )
    },

    async listPackages() {
      const { rows } = await pool.query<{
        position_id: string
        system_id: string | null
        scope: string | null
      }>(
        `SELECT p.position_id, i.system_id, i.scope FROM access_packages p
         LEFT JOIN access_package_items i ON i.position_id = p.position_id
         ORDER BY p.position_id, i.sort_order`,
      )
      const packages = new Map<string, AccessPackage>()
      for (const row of rows) {
        const item = packages.get(row.position_id) ?? { positionId: row.position_id, items: [] }
        if (row.system_id) item.items.push({ systemId: row.system_id, scope: row.scope })
        packages.set(row.position_id, item)
      }
      return [...packages.values()]
    },

    async savePackage(item) {
      const client = await pool.connect()
      try {
        await client.query('BEGIN')
        await writePackageItems(client, item)
        await client.query('COMMIT')
      } catch (error) {
        await client.query('ROLLBACK')
        throw error
      } finally {
        client.release()
      }
    },

    async listOwnPackages() {
      const { rows } = await pool.query<OwnPackage>(
        `SELECT person_id AS "personId", position_id AS "positionId", items
         FROM access_own_packages ORDER BY person_id`,
      )
      return rows
    },

    async saveOwnPackage(own) {
      await writeOwnPackages(pool, { personIds: [], own: [own] })
    },

    async dropLeftOwnPackage(personId) {
      if (!uuidPattern.test(personId)) return
      await pool.query(
        `DELETE FROM access_own_packages own USING people p
         WHERE own.person_id = $1 AND p.id = own.person_id AND p.position_id IS DISTINCT FROM own.position_id`,
        [personId],
      )
    },

    async listGrants(personId) {
      if (personId !== undefined && !uuidPattern.test(personId)) return []
      const { rows } = personId
        ? await pool.query<GrantRow>(
            'SELECT * FROM access_grants WHERE person_id = $1 ORDER BY granted_at, id',
            [personId],
          )
        : await pool.query<GrantRow>('SELECT * FROM access_grants ORDER BY granted_at, id')
      return rows.map(toGrant)
    },

    async saveGrant(grant) {
      await pool.query(
        `INSERT INTO access_grants (id, person_id, system_id, scope, source, position_id, status, granted_at, revoked_at, account_ref)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         ON CONFLICT (id) DO UPDATE
         SET person_id = EXCLUDED.person_id, system_id = EXCLUDED.system_id, scope = EXCLUDED.scope,
             source = EXCLUDED.source, position_id = EXCLUDED.position_id, status = EXCLUDED.status,
             granted_at = EXCLUDED.granted_at, revoked_at = EXCLUDED.revoked_at,
             account_ref = EXCLUDED.account_ref`,
        [
          grant.id,
          grant.personId,
          grant.systemId,
          grant.scope,
          grant.source,
          grant.positionId,
          grant.status,
          grant.grantedAt,
          grant.revokedAt,
          grant.accountRef,
        ],
      )
    },

    async listTasks(filter = {}) {
      if (filter.personId !== undefined && !uuidPattern.test(filter.personId)) return []
      const { rows } = await pool.query<TaskRow>(
        `SELECT * FROM access_tasks
         WHERE ($1::uuid IS NULL OR person_id = $1) AND ($2::text IS NULL OR status = $2)
         ORDER BY created_at, id`,
        [filter.personId ?? null, filter.status ?? null],
      )
      return rows.map(toTask)
    },

    async getTask(id) {
      if (!uuidPattern.test(id)) return undefined
      const { rows } = await pool.query<TaskRow>('SELECT * FROM access_tasks WHERE id = $1', [id])
      return rows[0] ? toTask(rows[0]) : undefined
    },

    async saveTask(task) {
      await pool.query(
        `INSERT INTO access_tasks (id, person_id, system_id, action, reason, scope, from_position_id, status,
           state, error, created_at, closed_at, closed_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
         ON CONFLICT (id) DO UPDATE
         SET person_id = EXCLUDED.person_id, system_id = EXCLUDED.system_id, action = EXCLUDED.action,
             reason = EXCLUDED.reason, scope = EXCLUDED.scope, from_position_id = EXCLUDED.from_position_id,
             status = EXCLUDED.status, state = EXCLUDED.state, error = EXCLUDED.error,
             created_at = EXCLUDED.created_at, closed_at = EXCLUDED.closed_at, closed_by = EXCLUDED.closed_by`,
        [
          task.id,
          task.personId,
          task.systemId,
          task.action,
          task.reason,
          task.scope,
          task.fromPositionId,
          task.status,
          task.state,
          task.error,
          task.createdAt,
          task.closedAt,
          task.closedBy,
        ],
      )
    },

    async getRevocationApproval(personId) {
      if (!uuidPattern.test(personId)) return undefined
      const { rows } = await pool.query<ApprovalRow>(
        'SELECT person_id, approved_by, approved_at FROM access_revocation_approvals WHERE person_id = $1',
        [personId],
      )
      return rows[0] ? toApproval(rows[0]) : undefined
    },

    async saveRevocationApproval(approval) {
      await pool.query(
        `INSERT INTO access_revocation_approvals (person_id, approved_by, approved_at)
         VALUES ($1, $2, $3)
         ON CONFLICT (person_id) DO UPDATE SET approved_by = EXCLUDED.approved_by, approved_at = EXCLUDED.approved_at`,
        [approval.personId, approval.approvedBy, approval.approvedAt],
      )
      return approval
    },

    async deleteRevocationApproval(personId) {
      if (!uuidPattern.test(personId)) return
      await pool.query('DELETE FROM access_revocation_approvals WHERE person_id = $1', [personId])
    },

    async listOutsiders() {
      const { rows } = await pool.query<{ email: string; marked_by: string; marked_at: Date }>(
        'SELECT email, marked_by, marked_at FROM access_outsiders ORDER BY email',
      )
      return rows.map(
        (row): Outsider => ({
          email: row.email,
          markedBy: row.marked_by,
          markedAt: row.marked_at.toISOString(),
        }),
      )
    },

    async saveOutsider(outsider) {
      await pool.query(
        `INSERT INTO access_outsiders (email, marked_by, marked_at) VALUES ($1, $2, $3)
         ON CONFLICT (email) DO NOTHING`,
        [outsider.email, outsider.markedBy, outsider.markedAt],
      )
    },

    async deleteOutsider(email) {
      await pool.query('DELETE FROM access_outsiders WHERE email = $1', [email])
    },
  }
}
