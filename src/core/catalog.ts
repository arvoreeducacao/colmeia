import type { Pool } from '../db/pool.js'
import { plainName } from './positions.js'

export type Db = Pick<Pool, 'query'>

export type NamedEntry = { id: string; name: string; archived: boolean; mergedInto?: string | null }

export class CatalogError extends Error {
  constructor(
    readonly code: 'not_found' | 'duplicate_name' | 'invalid_order',
    readonly existing: NamedEntry | null = null,
  ) {
    super(code)
    this.name = 'CatalogError'
  }
}

export async function inCatalog<T>(
  pool: Pool,
  name: 'positions' | 'seniorities',
  work: (db: Db) => Promise<T>,
): Promise<T> {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`catalog:${name}`])
    const result = await work(client)
    await client.query('COMMIT')
    return result
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}

export async function refuseSameTitle(db: Db, title: string, except: readonly string[] = []): Promise<void> {
  const { rows } = await db.query<NamedEntry>(
    `SELECT id, title AS name, archived_at IS NOT NULL AS archived FROM positions
     WHERE merged_into IS NULL AND NOT id = ANY($1::uuid[]) ORDER BY archived_at NULLS FIRST, id`,
    [except],
  )
  refuseSame(rows, title)
}

function refuseSame(entries: readonly NamedEntry[], name: string): void {
  const same = entries.find((entry) => plainName(entry.name) === plainName(name))
  if (same) throw new CatalogError('duplicate_name', same)
}

export type PositionCorrection = {
  personId: string
  from: { positionId: string | null; seniorityId: string | null }
  to: { positionId: string | null; seniorityId: string | null }
  by: string
}

export class PositionCatalog {
  constructor(private readonly pool: Pool) {}

  createPosition(title: string, by: string): Promise<string> {
    return inCatalog(this.pool, 'positions', async (db) => {
      await refuseSameTitle(db, title)
      await this.refuseMergedTitle(db, title)
      const { rows } = await db.query<{ id: string }>(
        `INSERT INTO positions (id, title, level, track, updated_by)
         VALUES (gen_random_uuid(), $1, NULL, 'individual', $2) RETURNING id`,
        [title, by],
      )
      return (rows[0] as { id: string }).id
    })
  }

  renamePosition(id: string, title: string, by: string): Promise<void> {
    return inCatalog(this.pool, 'positions', async (db) => {
      const { rows } = await db.query<{ title: string }>(
        'SELECT title FROM positions WHERE id = $1 AND merged_into IS NULL',
        [id],
      )
      const current = rows[0]
      if (!current) throw new CatalogError('not_found')
      if (current.title === title) return
      if (plainName(current.title) !== plainName(title)) await refuseSameTitle(db, title, [id])
      await db.query(
        `UPDATE positions SET title = $2, updated_by = $3, updated_at = now(),
           former_names = former_names || jsonb_build_array(jsonb_build_object('title', title, 'level', level))
         WHERE id = $1`,
        [id, title, by],
      )
    })
  }

  archivePosition(id: string, archived: boolean, by: string): Promise<void> {
    return this.setArchived('positions', id, archived, by)
  }

  createSeniority(name: string, by: string): Promise<string> {
    return inCatalog(this.pool, 'seniorities', async (db) => {
      await this.refuseSameSeniority(db, name)
      const { rows } = await db.query<{ id: string }>(
        `INSERT INTO seniorities (name, rank, updated_by)
         SELECT $1, coalesce(max(rank), 0) + 1, $2 FROM seniorities RETURNING id`,
        [name, by],
      )
      return (rows[0] as { id: string }).id
    })
  }

  renameSeniority(id: string, name: string, by: string): Promise<void> {
    return inCatalog(this.pool, 'seniorities', async (db) => {
      await this.refuseSameSeniority(db, name, id)
      const { rowCount } = await db.query(
        'UPDATE seniorities SET name = $2, updated_by = $3, updated_at = now() WHERE id = $1',
        [id, name, by],
      )
      if (!rowCount) throw new CatalogError('not_found')
    })
  }

  archiveSeniority(id: string, archived: boolean, by: string): Promise<void> {
    return this.setArchived('seniorities', id, archived, by)
  }

  orderSeniorities(ids: readonly string[], by: string): Promise<void> {
    return inCatalog(this.pool, 'seniorities', async (db) => {
      const { rows } = await db.query<{ id: string }>(
        'SELECT id FROM seniorities WHERE archived_at IS NULL ORDER BY rank, name',
      )
      const known = new Set(rows.map((row) => row.id))
      if (ids.length !== known.size || new Set(ids).size !== known.size || ids.some((id) => !known.has(id)))
        throw new CatalogError('invalid_order')
      await db.query(
        `UPDATE seniorities SET rank = chosen.rank, updated_by = $2, updated_at = now()
         FROM unnest($1::uuid[]) WITH ORDINALITY AS chosen (id, rank)
         WHERE seniorities.id = chosen.id AND seniorities.rank <> chosen.rank`,
        [ids, by],
      )
    })
  }

  async recordCorrection({ personId, from, to, by }: PositionCorrection): Promise<void> {
    await this.pool.query(
      `INSERT INTO person_position_corrections
         (person_id, from_position_id, to_position_id, from_seniority_id, to_seniority_id, corrected_by)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [personId, from.positionId, to.positionId, from.seniorityId, to.seniorityId, by],
    )
  }

  private async setArchived(
    table: 'positions' | 'seniorities',
    id: string,
    archived: boolean,
    by: string,
  ): Promise<void> {
    const { rowCount } = await this.pool.query(
      `UPDATE ${table} SET updated_by = $3, updated_at = now(),
         archived_at = CASE WHEN $2 THEN coalesce(archived_at, now()) END
       WHERE id = $1${table === 'positions' ? ' AND merged_into IS NULL' : ''}`,
      [id, archived, by],
    )
    if (!rowCount) throw new CatalogError('not_found')
  }

  private async refuseMergedTitle(db: Db, title: string): Promise<void> {
    const { rows } = await db.query<NamedEntry>(
      `SELECT p.id, p.title AS name, true AS archived, kept.title AS "mergedInto"
       FROM positions p JOIN positions kept ON kept.id = p.merged_into ORDER BY p.id`,
    )
    refuseSame(rows, title)
  }

  private async refuseSameSeniority(db: Db, name: string, except: string | null = null): Promise<void> {
    const { rows } = await db.query<NamedEntry>(
      `SELECT id, name, archived_at IS NOT NULL AS archived FROM seniorities
       WHERE $1::uuid IS NULL OR id <> $1 ORDER BY rank`,
      [except],
    )
    refuseSame(rows, name)
  }
}
