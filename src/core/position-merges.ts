import type { Pool } from '../db/pool.js'
import { CatalogError, type Db, inCatalog, refuseSameTitle } from './catalog.js'

export type MergeItem = { systemId: string; scope: string | null }

export type MergeOwnPackage = { personId: string; positionId: string; items: MergeItem[] }

export type MergeChanges = {
  title: { before: string; after: string }
  level: { before: string | null; after: string | null }
  members: { positionId: string; title: string; level: string | null; seniorityId: string | null }[]
  access: { before: MergeItem[]; after: MergeItem[] } | null
  tracks: { trackId: string; before: string[]; after: string[] }[]
  own?: { before: MergeOwnPackage[]; after: MergeOwnPackage[] }
}

export type PositionMerge = {
  id: string
  positionId: string
  changes: MergeChanges
  people: number
  mergedBy: string | null
  mergedAt: string
  undoneBy: string | null
  undoneAt: string | null
}

export type MergeMove = {
  personId: string
  fromPositionId: string
  fromSeniorityId: string | null
  toSeniorityId: string | null
}

export class MergeError extends Error {
  constructor(readonly code: 'not_found' | 'already_undone' | 'later_merge') {
    super(code)
    this.name = 'MergeError'
  }
}

type MergeRow = {
  id: string
  position_id: string
  changes: MergeChanges
  people: number
  merged_by: string | null
  merged_at: Date
  undone_by: string | null
  undone_at: Date | null
}

const mergeFromRow = (row: MergeRow): PositionMerge => ({
  id: row.id,
  positionId: row.position_id,
  changes: row.changes,
  people: row.people,
  mergedBy: row.merged_by,
  mergedAt: row.merged_at.toISOString(),
  undoneBy: row.undone_by,
  undoneAt: row.undone_at?.toISOString() ?? null,
})

const mergeSelect = `SELECT m.*, (
    SELECT count(*)::int FROM position_merge_people moved
    JOIN people p ON p.id = moved.person_id AND p.status <> 'offboarded'
    WHERE moved.merge_id = m.id
  ) AS people FROM position_merges m`

const laterMerge = `SELECT later.id FROM position_merges later
  WHERE later.undone_at IS NULL AND later.id <> $1
    AND later.merged_at > (SELECT merged_at FROM position_merges WHERE id = $1)
    AND (later.position_id = $2::uuid
      OR later.changes->'members' @> jsonb_build_array(jsonb_build_object('positionId', ($2::uuid)::text)))
  ORDER BY later.merged_at DESC LIMIT 1`

export class PositionMerges {
  constructor(private readonly pool: Pool) {}

  async list(): Promise<PositionMerge[]> {
    const { rows } = await this.pool.query<MergeRow>(`${mergeSelect} ORDER BY m.merged_at DESC, m.id`)
    return rows.map(mergeFromRow)
  }

  async get(id: string): Promise<PositionMerge> {
    const { rows } = await this.pool.query<MergeRow>(`${mergeSelect} WHERE m.id = $1`, [id])
    if (!rows[0]) throw new MergeError('not_found')
    return mergeFromRow(rows[0])
  }

  async isCovered(merge: PositionMerge): Promise<boolean> {
    return this.coveredBy(this.pool, merge)
  }

  async moves(mergeId: string): Promise<MergeMove[]> {
    const { rows } = await this.pool.query<MergeMove>(
      `SELECT person_id AS "personId", from_position_id AS "fromPositionId",
         from_seniority_id AS "fromSeniorityId", to_seniority_id AS "toSeniorityId"
       FROM position_merge_people WHERE merge_id = $1 ORDER BY person_id`,
      [mergeId],
    )
    return rows
  }

  apply(
    input: { positionId: string; changes: MergeChanges; by: string },
    also: (db: Db) => Promise<void>,
  ): Promise<string> {
    const { positionId, changes, by } = input
    const memberIds = changes.members.map((member) => member.positionId)
    const seniorityIds = changes.members.map((member) => member.seniorityId)
    return inCatalog(this.pool, 'positions', async (db) => {
      const { rows: open } = await db.query<{ id: string }>(
        `SELECT id FROM positions WHERE id = ANY($1::uuid[]) AND merged_into IS NULL
           AND (id <> $2 OR archived_at IS NULL) FOR UPDATE`,
        [memberIds, positionId],
      )
      if (open.length !== memberIds.length || !memberIds.includes(positionId))
        throw new CatalogError('not_found')
      if (changes.title.after !== changes.title.before)
        await refuseSameTitle(db, changes.title.after, memberIds)
      const { rows } = await db.query<{ id: string }>(
        'INSERT INTO position_merges (position_id, changes, merged_by) VALUES ($1, $2, $3) RETURNING id',
        [positionId, JSON.stringify(changes), by],
      )
      const mergeId = (rows[0] as { id: string }).id
      await db.query(
        `INSERT INTO position_merge_people (merge_id, person_id, from_position_id, from_seniority_id, to_seniority_id)
         SELECT $1, p.id, p.position_id, p.seniority_id, coalesce(p.seniority_id, member.seniority_id)
         FROM people p
         JOIN unnest($2::uuid[], $3::uuid[]) AS member (position_id, seniority_id)
           ON member.position_id = p.position_id
         WHERE p.position_id <> $4 OR (p.seniority_id IS NULL AND member.seniority_id IS NOT NULL)`,
        [mergeId, memberIds, seniorityIds, positionId],
      )
      await db.query(
        `UPDATE people p SET position_id = $2, seniority_id = moved.to_seniority_id, updated_at = now()
         FROM position_merge_people moved WHERE moved.merge_id = $1 AND p.id = moved.person_id`,
        [mergeId, positionId],
      )
      await db.query(
        `UPDATE positions p SET merged_into = $1, merged_seniority_id = member.seniority_id,
           updated_by = $4, updated_at = now()
         FROM unnest($2::uuid[], $3::uuid[]) AS member (position_id, seniority_id)
         WHERE p.id = member.position_id AND p.id <> $1`,
        [positionId, memberIds, seniorityIds, by],
      )
      if (changes.title.after !== changes.title.before || changes.level.after !== changes.level.before)
        await db.query(
          `UPDATE positions SET title = $2, level = $3, updated_by = $4, updated_at = now(),
             former_names = former_names || jsonb_build_array(jsonb_build_object('title', title, 'level', level))
           WHERE id = $1`,
          [positionId, changes.title.after, changes.level.after, by],
        )
      await also(db)
      return mergeId
    })
  }

  undo(merge: PositionMerge, by: string, also: (db: Db) => Promise<void>): Promise<void> {
    const { id, positionId, changes } = merge
    return inCatalog(this.pool, 'positions', async (db) => {
      const { rowCount } = await db.query(
        'UPDATE position_merges SET undone_by = $2, undone_at = now() WHERE id = $1 AND undone_at IS NULL',
        [id, by],
      )
      if (!rowCount) throw new MergeError('already_undone')
      if (await this.coveredBy(db, merge)) throw new MergeError('later_merge')
      await db.query(
        `UPDATE positions SET merged_into = NULL, merged_seniority_id = NULL, updated_by = $2, updated_at = now()
         WHERE merged_into = $1 AND id = ANY($3::uuid[])`,
        [positionId, by, changes.members.map((member) => member.positionId)],
      )
      await db.query(
        `UPDATE people p SET position_id = moved.from_position_id, updated_at = now(),
           seniority_id = CASE WHEN p.seniority_id IS NOT DISTINCT FROM moved.to_seniority_id
             THEN moved.from_seniority_id ELSE p.seniority_id END
         FROM position_merge_people moved
         WHERE moved.merge_id = $1 AND p.id = moved.person_id AND p.position_id = $2`,
        [id, positionId],
      )
      await db.query(
        `UPDATE positions SET title = $2, level = $3, updated_by = $6, updated_at = now(),
           former_names = former_names || jsonb_build_array(jsonb_build_object('title', title, 'level', level))
         WHERE id = $1 AND title = $4::text AND level IS NOT DISTINCT FROM $5::text
           AND ($2::text, $3::text) IS DISTINCT FROM ($4::text, $5::text)`,
        [
          positionId,
          changes.title.before,
          changes.level.before,
          changes.title.after,
          changes.level.after,
          by,
        ],
      )
      await also(db)
    })
  }

  private async coveredBy(db: Db, merge: PositionMerge): Promise<boolean> {
    const { rows } = await db.query(laterMerge, [merge.id, merge.positionId])
    return rows.length > 0
  }
}
