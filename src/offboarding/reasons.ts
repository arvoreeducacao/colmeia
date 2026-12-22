import type { Pool } from '../db/pool.js'
import type { ReasonName } from './numbers-model.js'
import type { DecidedBy, ExitReason, NewReason, ReasonPatch } from './register-model.js'

export class DuplicateReason extends Error {
  constructor(readonly archived: boolean) {
    super('an exit reason with this name already exists')
    this.name = 'DuplicateReason'
  }
}

type ReasonRow = { id: string; decided_by: DecidedBy; name: string; archived_at: Date | null }

const reasonFromRow = (row: ReasonRow): ExitReason => ({
  id: row.id,
  decidedBy: row.decided_by,
  name: row.name,
  archived: row.archived_at !== null,
})

const COLUMNS = 'id, decided_by, name, archived_at'

export class ExitReasons {
  constructor(private readonly pool: Pool) {}

  async list(): Promise<ExitReason[]> {
    const { rows } = await this.pool.query<ReasonRow>(
      `SELECT ${COLUMNS} FROM exit_reasons ORDER BY decided_by, lower(name)`,
    )
    return rows.map(reasonFromRow)
  }

  async open(decidedBy: DecidedBy): Promise<ExitReason[]> {
    return (await this.list()).filter((reason) => reason.decidedBy === decidedBy && !reason.archived)
  }

  async names(): Promise<ReasonName[]> {
    const { rows } = await this.pool.query<{ decided_by: DecidedBy; name: string; former_names: string[] }>(
      'SELECT decided_by, name, former_names FROM exit_reasons',
    )
    return rows.map((row) => ({ decidedBy: row.decided_by, name: row.name, formerNames: row.former_names }))
  }

  async create({ decidedBy, name }: NewReason, by: string): Promise<ExitReason> {
    return this.unlessTaken(decidedBy, name, async () => {
      const { rows } = await this.pool.query<ReasonRow>(
        `INSERT INTO exit_reasons (decided_by, name, updated_by) VALUES ($1, $2, $3) RETURNING ${COLUMNS}`,
        [decidedBy, name, by],
      )
      return reasonFromRow(rows[0] as ReasonRow)
    })
  }

  async change(id: string, patch: ReasonPatch, by: string): Promise<ExitReason | undefined> {
    const current = (await this.list()).find((reason) => reason.id === id)
    if (!current) return undefined
    const name = patch.name ?? current.name
    const archived = patch.archived ?? current.archived
    return this.unlessTaken(current.decidedBy, name, async () => {
      const { rows } = await this.pool.query<ReasonRow>(
        `UPDATE exit_reasons
         SET former_names = CASE WHEN name = $2 THEN former_names
                                 ELSE (former_names - $2::text) || jsonb_build_array(name) END,
             name = $2, archived_at = CASE WHEN $3 THEN coalesce(archived_at, now()) END,
             updated_by = $4, updated_at = now()
         WHERE id = $1 RETURNING ${COLUMNS}`,
        [id, name, archived, by],
      )
      return rows[0] ? reasonFromRow(rows[0]) : undefined
    })
  }

  private async unlessTaken<T>(decidedBy: DecidedBy, name: string, write: () => Promise<T>): Promise<T> {
    try {
      return await write()
    } catch (error) {
      if ((error as { code?: string }).code !== '23505') throw error
      const same = (await this.list()).find(
        (reason) => reason.decidedBy === decidedBy && reason.name.toLowerCase() === name.toLowerCase(),
      )
      throw new DuplicateReason(same?.archived ?? false)
    }
  }
}
