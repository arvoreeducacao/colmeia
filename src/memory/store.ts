import type { Pool } from '../db/pool.js'
import type { NoteKind, NoteSource } from './model.js'

export type NoteRow = {
  id: string
  personId: string
  kind: NoteKind
  content: string
  source: NoteSource
  authorId: string | null
  createdAt: string
  removedAt: string | null
  removedBy: string | null
}

type Row = {
  id: string
  person_id: string
  kind: NoteKind
  content: string
  source: NoteSource
  author_id: string | null
  created_at: Date
  removed_at: Date | null
  removed_by: string | null
}

const fromRow = (row: Row): NoteRow => ({
  id: row.id,
  personId: row.person_id,
  kind: row.kind,
  content: row.content,
  source: row.source,
  authorId: row.author_id,
  createdAt: row.created_at.toISOString(),
  removedAt: row.removed_at?.toISOString() ?? null,
  removedBy: row.removed_by,
})

export class MemoryStore {
  constructor(private readonly pool: Pool) {}

  async insert(note: Omit<NoteRow, 'createdAt' | 'removedAt' | 'removedBy'>, at: Date): Promise<NoteRow> {
    const { rows } = await this.pool.query<Row>(
      `INSERT INTO memory_notes (id, person_id, kind, content, source, author_id, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [note.id, note.personId, note.kind, note.content, note.source, note.authorId, at],
    )
    return fromRow(rows[0] as Row)
  }

  async list(personId: string, kinds?: readonly NoteKind[]): Promise<NoteRow[]> {
    const { rows } = await this.pool.query<Row>(
      `SELECT * FROM memory_notes
       WHERE person_id = $1 AND removed_at IS NULL AND ($2::text[] IS NULL OR kind = ANY($2::text[]))
       ORDER BY created_at, id`,
      [personId, kinds ? [...kinds] : null],
    )
    return rows.map(fromRow)
  }

  async count(personId: string): Promise<number> {
    const { rows } = await this.pool.query<{ count: string }>(
      'SELECT count(*) FROM memory_notes WHERE person_id = $1 AND removed_at IS NULL',
      [personId],
    )
    return Number(rows[0]?.count ?? 0)
  }

  async get(id: string): Promise<NoteRow | undefined> {
    const { rows } = await this.pool.query<Row>('SELECT * FROM memory_notes WHERE id = $1', [id])
    return rows[0] ? fromRow(rows[0]) : undefined
  }

  async remove(id: string, by: string, at: Date): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      'UPDATE memory_notes SET removed_at = $3, removed_by = $2 WHERE id = $1 AND removed_at IS NULL',
      [id, by, at],
    )
    return rowCount === 1
  }

  async restore(id: string, by: string, since: Date): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      `UPDATE memory_notes SET removed_at = NULL, removed_by = NULL
       WHERE id = $1 AND removed_by = $2 AND removed_at > $3`,
      [id, by, since],
    )
    return rowCount === 1
  }

  async purge(before: Date): Promise<number> {
    const { rowCount } = await this.pool.query(
      'DELETE FROM memory_notes WHERE removed_at IS NOT NULL AND removed_at <= $1',
      [before],
    )
    return rowCount ?? 0
  }
}
