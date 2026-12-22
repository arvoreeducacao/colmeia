import type { Pool } from '../db/pool.js'
import type { LinkContract, LinkPlace, QuickLink, QuickLinkInput } from './model.js'

export type QuickLinkStore = {
  list(): Promise<QuickLink[]>
  create(input: QuickLinkInput, by: string): Promise<QuickLink>
  update(id: string, input: QuickLinkInput, by: string): Promise<QuickLink | undefined>
  remove(id: string): Promise<boolean>
}

type Row = {
  id: string
  place: LinkPlace
  title: string
  note: string
  url: string
  contracts: LinkContract[]
  updated_at: Date
}

const columns = 'id, place, title, note, url, contracts, updated_at'

const toLink = (row: Row): QuickLink => ({
  id: row.id,
  place: row.place,
  title: row.title,
  note: row.note,
  url: row.url,
  contracts: row.contracts,
  updatedAt: row.updated_at.toISOString(),
})

const values = (input: QuickLinkInput) => [input.place, input.title, input.note, input.url, input.contracts]

export function createPostgresQuickLinkStore(pool: Pool): QuickLinkStore {
  return {
    async list() {
      const { rows } = await pool.query<Row>(`SELECT ${columns} FROM quick_links ORDER BY created_at, id`)
      return rows.map(toLink)
    },
    async create(input, by) {
      const { rows } = await pool.query<Row>(
        `INSERT INTO quick_links (place, title, note, url, contracts, updated_by)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING ${columns}`,
        [...values(input), by],
      )
      return toLink(rows[0] as Row)
    },
    async update(id, input, by) {
      const { rows } = await pool.query<Row>(
        `UPDATE quick_links SET place = $1, title = $2, note = $3, url = $4, contracts = $5,
           updated_by = $6, updated_at = now()
         WHERE id = $7 RETURNING ${columns}`,
        [...values(input), by, id],
      )
      return rows[0] && toLink(rows[0])
    },
    async remove(id) {
      const { rowCount } = await pool.query('DELETE FROM quick_links WHERE id = $1', [id])
      return rowCount === 1
    },
  }
}
