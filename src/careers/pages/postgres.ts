import type { Pool } from '../../db/pool.js'
import { emptyState, type PagesRepository } from './repository.js'
import { type PageKey, type PageState, type PageVersion, pageKeys } from './types.js'

type VersionRow = {
  page_key: PageKey
  version: number
  html: string
  css: string
  created_by: string
  created_at: Date
}

type StateRow = {
  page_key: PageKey
  published_version: number | null
  published_by: string | null
  published_at: Date | null
  latest_version: number | null
  updated_at: Date | null
}

const toVersion = (row: VersionRow): PageVersion => ({
  page: row.page_key,
  number: row.version,
  html: row.html,
  css: row.css,
  createdBy: row.created_by,
  createdAt: row.created_at.toISOString(),
})

const uniqueViolation = '23505'
const maxAttempts = 3

export function createPostgresPagesRepository(pool: Pool): PagesRepository {
  const stateQuery = `
    SELECT k.page_key, p.published_version, p.published_by, p.published_at,
           v.latest_version, v.updated_at
    FROM unnest($1::text[]) AS k(page_key)
    LEFT JOIN careers_pages p ON p.page_key = k.page_key
    LEFT JOIN (
      SELECT page_key, max(version) AS latest_version, max(created_at) AS updated_at
      FROM careers_page_versions GROUP BY page_key
    ) v ON v.page_key = k.page_key`

  const toState = (row: StateRow): PageState => ({
    ...emptyState(row.page_key),
    publishedVersion: row.published_version,
    publishedBy: row.published_by,
    publishedAt: row.published_at?.toISOString() ?? null,
    latestVersion: row.latest_version,
    updatedAt: row.updated_at?.toISOString() ?? null,
  })

  return {
    persistent: true,
    async states() {
      const { rows } = await pool.query<StateRow>(stateQuery, [pageKeys])
      const byKey = new Map(rows.map((row) => [row.page_key, toState(row)]))
      return pageKeys.map((page) => byKey.get(page) ?? emptyState(page))
    },
    async versions(page) {
      const { rows } = await pool.query<VersionRow>(
        'SELECT * FROM careers_page_versions WHERE page_key = $1 ORDER BY version DESC',
        [page],
      )
      return rows.map(toVersion)
    },
    async addVersion(page, source, createdBy, at) {
      for (let attempt = 1; ; attempt++) {
        try {
          const { rows } = await pool.query<VersionRow>(
            `INSERT INTO careers_page_versions (page_key, version, html, css, created_by, created_at)
             SELECT $1, coalesce(max(version), 0) + 1, $2, $3, $4, $5
             FROM careers_page_versions WHERE page_key = $1
             RETURNING *`,
            [page, source.html, source.css, createdBy, at],
          )
          const row = rows[0]
          if (!row) throw new Error('page version was not stored')
          return toVersion(row)
        } catch (error) {
          const code = (error as { code?: string }).code
          if (code !== uniqueViolation || attempt >= maxAttempts) throw error
        }
      }
    },
    async publish(page, number, publishedBy, at) {
      const exists = await pool.query(
        'SELECT 1 FROM careers_page_versions WHERE page_key = $1 AND version = $2',
        [page, number],
      )
      if (exists.rowCount === 0) return null
      await pool.query(
        `INSERT INTO careers_pages (page_key, published_version, published_by, published_at)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (page_key) DO UPDATE
         SET published_version = EXCLUDED.published_version,
             published_by = EXCLUDED.published_by,
             published_at = EXCLUDED.published_at`,
        [page, number, publishedBy, at],
      )
      const { rows } = await pool.query<StateRow>(`${stateQuery} WHERE k.page_key = $2`, [pageKeys, page])
      const row = rows[0]
      return row ? toState(row) : null
    },
    async published(page) {
      const { rows } = await pool.query<VersionRow>(
        `SELECT v.* FROM careers_pages p
         JOIN careers_page_versions v ON v.page_key = p.page_key AND v.version = p.published_version
         WHERE p.page_key = $1`,
        [page],
      )
      const row = rows[0]
      return row ? toVersion(row) : null
    },
  }
}
