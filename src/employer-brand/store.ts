import { randomUUID } from 'node:crypto'
import type { ReviewAlertStore } from '../careers/reviews/store.js'
import type { EmployerReviewAlert } from '../careers/reviews/types.js'
import type { Pool } from '../db/pool.js'
import type { Mention, Review, Terms, Theme, Tone } from './model.js'

export type RunKind = 'search' | 'digest'
export type Run = {
  id: string
  kind: RunKind
  status: 'running' | 'done' | 'failed'
  startedAt: string
  finishedAt: string | null
}

export type NewMention = Omit<Mention, 'id' | 'foundAt' | 'dismissed'>
export type NewTheme = { tone: Tone; title: string; reviewIds: string[]; mentionIds: string[] }

const LIST_LIMIT = 200

type ReviewRow = {
  id: string
  source: 'glassdoor'
  kind: Review['kind']
  count: number
  rating: string | null
  title: string | null
  url: string | null
  received_at: Date
  read_at: Date | null
}

const toReview = (row: ReviewRow): Review => ({
  id: row.id,
  source: row.source,
  kind: row.kind,
  count: row.count,
  rating: row.rating === null ? null : Number(row.rating),
  title: row.title,
  url: row.url,
  receivedAt: row.received_at.toISOString(),
  readAt: row.read_at?.toISOString() ?? null,
})

type MentionRow = {
  id: string
  source: Mention['source']
  site: string
  url: string
  title: string
  excerpt: string
  published_on: string | null
  found_at: Date
  dismissed_at: Date | null
}

const mentionColumns =
  "id, source, site, url, title, excerpt, to_char(published_on, 'YYYY-MM-DD') AS published_on, found_at, dismissed_at"

const toMention = (row: MentionRow): Mention => ({
  id: row.id,
  source: row.source,
  site: row.site,
  url: row.url,
  title: row.title,
  excerpt: row.excerpt,
  publishedOn: row.published_on,
  foundAt: row.found_at.toISOString(),
  dismissed: row.dismissed_at !== null,
})

type ThemeRow = {
  id: string
  tone: Tone
  title: string
  review_ids: string[]
  mention_ids: string[]
  dismissed_at: Date | null
}

const toTheme = (row: ThemeRow): Theme => ({
  id: row.id,
  tone: row.tone,
  title: row.title,
  reviewIds: row.review_ids,
  mentionIds: row.mention_ids,
  dismissed: row.dismissed_at !== null,
})

type RunRow = {
  id: string
  kind: RunKind
  status: Run['status']
  started_at: Date
  finished_at: Date | null
}

const toRun = (row: RunRow): Run => ({
  id: row.id,
  kind: row.kind,
  status: row.status,
  startedAt: row.started_at.toISOString(),
  finishedAt: row.finished_at?.toISOString() ?? null,
})

export class EmployerBrandStore implements ReviewAlertStore {
  constructor(private readonly pool: Pool) {}

  async add(alert: EmployerReviewAlert): Promise<{ alerted: boolean }> {
    await this.pool.query(
      `INSERT INTO employer_brand_reviews (id, key, source, kind, count, rating, title, url, received_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) ON CONFLICT (key) DO NOTHING`,
      [
        randomUUID(),
        alert.key,
        alert.source,
        alert.kind,
        alert.count,
        alert.rating,
        alert.title,
        alert.url,
        alert.receivedAt,
      ],
    )
    const { rows } = await this.pool.query<{ alerted: boolean }>(
      'SELECT alerted_at IS NOT NULL AS alerted FROM employer_brand_reviews WHERE key = $1',
      [alert.key],
    )
    return { alerted: rows[0]?.alerted ?? false }
  }

  async markAlerted(key: string): Promise<void> {
    await this.pool.query('UPDATE employer_brand_reviews SET alerted_at = now() WHERE key = $1', [key])
  }

  async reviews(): Promise<Review[]> {
    const { rows } = await this.pool.query<ReviewRow>(
      'SELECT * FROM employer_brand_reviews ORDER BY received_at DESC, id LIMIT $1',
      [LIST_LIMIT],
    )
    return rows.map(toReview)
  }

  async setRead(id: string, personId: string | null): Promise<Review | null> {
    const { rows } = await this.pool.query<ReviewRow>(
      `UPDATE employer_brand_reviews SET read_by = $2,
         read_at = CASE WHEN $2::uuid IS NULL THEN NULL ELSE COALESCE(read_at, now()) END
       WHERE id = $1 RETURNING *`,
      [id, personId],
    )
    return rows[0] ? toReview(rows[0]) : null
  }

  async addMentions(mentions: readonly NewMention[]): Promise<number> {
    let added = 0
    for (const mention of mentions) {
      const { rowCount } = await this.pool.query(
        `INSERT INTO employer_brand_mentions (id, url, source, site, title, excerpt, published_on)
         VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (url) DO NOTHING`,
        [
          randomUUID(),
          mention.url,
          mention.source,
          mention.site,
          mention.title,
          mention.excerpt,
          mention.publishedOn,
        ],
      )
      added += rowCount ?? 0
    }
    return added
  }

  async mentions(): Promise<Mention[]> {
    const { rows } = await this.pool.query<MentionRow>(
      `SELECT ${mentionColumns} FROM employer_brand_mentions
       ORDER BY COALESCE(published_on, (found_at AT TIME ZONE 'UTC')::date) DESC, found_at DESC, id LIMIT $1`,
      [LIST_LIMIT],
    )
    return rows.map(toMention)
  }

  async mentionsFoundSince(since: string): Promise<Mention[]> {
    const { rows } = await this.pool.query<MentionRow>(
      `SELECT ${mentionColumns} FROM employer_brand_mentions
       WHERE found_at > $1::timestamptz AND dismissed_at IS NULL
       ORDER BY published_on DESC NULLS LAST, found_at DESC, id`,
      [since],
    )
    return rows.map(toMention)
  }

  async setMentionDismissed(id: string, personId: string | null): Promise<Mention | null> {
    const { rows } = await this.pool.query<MentionRow>(
      `UPDATE employer_brand_mentions SET dismissed_by = $2,
         dismissed_at = CASE WHEN $2::uuid IS NULL THEN NULL ELSE now() END
       WHERE id = $1 RETURNING ${mentionColumns}`,
      [id, personId],
    )
    return rows[0] ? toMention(rows[0]) : null
  }

  async themes(): Promise<Theme[]> {
    const { rows } = await this.pool.query<ThemeRow>(
      `SELECT * FROM employer_brand_themes
       ORDER BY cardinality(review_ids) + cardinality(mention_ids) DESC, created_at, id`,
    )
    return rows.map(toTheme)
  }

  async replaceThemes(themes: readonly NewTheme[]): Promise<void> {
    const client = await this.pool.connect()
    try {
      await client.query('BEGIN')
      await client.query('DELETE FROM employer_brand_themes WHERE dismissed_at IS NULL')
      for (const theme of themes)
        await client.query(
          `INSERT INTO employer_brand_themes (id, tone, title, review_ids, mention_ids)
           VALUES ($1, $2, $3, $4, $5)`,
          [randomUUID(), theme.tone, theme.title, theme.reviewIds, theme.mentionIds],
        )
      await client.query('COMMIT')
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }
  }

  async setThemeDismissed(id: string, personId: string | null): Promise<Theme | null> {
    const { rows } = await this.pool.query<ThemeRow>(
      `UPDATE employer_brand_themes SET dismissed_by = $2,
         dismissed_at = CASE WHEN $2::uuid IS NULL THEN NULL ELSE now() END
       WHERE id = $1 RETURNING *`,
      [id, personId],
    )
    return rows[0] ? toTheme(rows[0]) : null
  }

  async terms(): Promise<Terms> {
    const { rows } = await this.pool.query<{ kind: 'search' | 'ignore'; term: string }>(
      'SELECT kind, term FROM employer_brand_terms ORDER BY position, id',
    )
    const of = (kind: string) => rows.filter((row) => row.kind === kind).map((row) => row.term)
    return { search: of('search'), ignore: of('ignore') }
  }

  async saveTerms(terms: Terms, personId: string | null): Promise<void> {
    const client = await this.pool.connect()
    try {
      await client.query('BEGIN')
      await client.query('DELETE FROM employer_brand_terms')
      for (const kind of ['search', 'ignore'] as const)
        for (const [position, term] of terms[kind].entries())
          await client.query(
            `INSERT INTO employer_brand_terms (id, kind, term, position, created_by)
             VALUES ($1, $2, $3, $4, $5)`,
            [randomUUID(), kind, term, position, personId],
          )
      await client.query('COMMIT')
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }
  }

  async startRun(kind: RunKind, at: Date): Promise<string> {
    const id = randomUUID()
    await this.pool.query(
      "INSERT INTO employer_brand_runs (id, kind, status, started_at) VALUES ($1, $2, 'running', $3)",
      [id, kind, at],
    )
    return id
  }

  async finishRun(
    id: string,
    result: { status: 'done' | 'failed'; found?: number; error?: string },
    at: Date,
  ): Promise<void> {
    await this.pool.query(
      `UPDATE employer_brand_runs SET status = $2, found = $3, error = $4, finished_at = $5 WHERE id = $1`,
      [id, result.status, result.found ?? 0, result.error ?? null, at],
    )
  }

  async runs(kind: RunKind, limit = 10): Promise<Run[]> {
    const { rows } = await this.pool.query<RunRow>(
      'SELECT * FROM employer_brand_runs WHERE kind = $1 ORDER BY started_at DESC, id LIMIT $2',
      [kind, limit],
    )
    return rows.map(toRun)
  }

  async lastDone(kind: RunKind): Promise<Run | null> {
    const { rows } = await this.pool.query<RunRow>(
      `SELECT * FROM employer_brand_runs WHERE kind = $1 AND status = 'done'
       ORDER BY started_at DESC LIMIT 1`,
      [kind],
    )
    return rows[0] ? toRun(rows[0]) : null
  }

  async firstDone(kind: RunKind): Promise<Run | null> {
    const { rows } = await this.pool.query<RunRow>(
      `SELECT * FROM employer_brand_runs WHERE kind = $1 AND status = 'done'
       ORDER BY started_at LIMIT 1`,
      [kind],
    )
    return rows[0] ? toRun(rows[0]) : null
  }
}
