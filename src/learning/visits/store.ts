import type { Pool } from '../../db/pool.js'

export const maxVisitSeconds = 2 * 60 * 60
const clockSlackSeconds = 5

export type Visit = { id: string; personId: string; trackId: string; lessonId: string }

export type VisitTotal = {
  personId: string
  trackId: string
  lessonId: string
  opens: number
  seconds: number
  firstAt: string
  lastAt: string
}

export type VisitStore = {
  open(visit: Visit, at: string): Promise<void>
  touch(visit: Visit, seconds: number, at: string): Promise<boolean>
  totals(personId?: string): Promise<VisitTotal[]>
}

type SavedVisit = Visit & { openedAt: string; seenAt: string; seconds: number }

export class InMemoryVisitStore implements VisitStore {
  private readonly saved = new Map<string, SavedVisit>()

  async open(visit: Visit, at: string) {
    if (!this.saved.has(visit.id))
      this.saved.set(visit.id, { ...visit, openedAt: at, seenAt: at, seconds: 0 })
  }

  async touch(visit: Visit, seconds: number, at: string) {
    const found = this.saved.get(visit.id)
    if (
      !found ||
      found.personId !== visit.personId ||
      found.trackId !== visit.trackId ||
      found.lessonId !== visit.lessonId
    )
      return false
    const elapsed = Math.floor((Date.parse(at) - Date.parse(found.openedAt)) / 1000) + clockSlackSeconds
    found.seconds = Math.max(found.seconds, Math.min(seconds, elapsed, maxVisitSeconds))
    if (at > found.seenAt) found.seenAt = at
    return true
  }

  async totals(personId?: string) {
    const totals = new Map<string, VisitTotal>()
    for (const visit of this.saved.values()) {
      if (personId !== undefined && visit.personId !== personId) continue
      const key = JSON.stringify([visit.personId, visit.trackId, visit.lessonId])
      const { personId: person, trackId, lessonId } = visit
      const total = totals.get(key) ?? {
        personId: person,
        trackId,
        lessonId,
        opens: 0,
        seconds: 0,
        firstAt: visit.openedAt,
        lastAt: visit.seenAt,
      }
      total.opens += 1
      total.seconds += visit.seconds
      if (visit.openedAt < total.firstAt) total.firstAt = visit.openedAt
      if (visit.seenAt > total.lastAt) total.lastAt = visit.seenAt
      totals.set(key, total)
    }
    return [...totals.values()]
  }
}

type TotalRow = {
  person_id: string
  track_id: string
  lesson_id: string
  opens: number
  seconds: number
  first_at: Date
  last_at: Date
}

export function createPostgresVisitStore(pool: Pool): VisitStore {
  return {
    async open({ id, personId, trackId, lessonId }, at) {
      await pool.query(
        `INSERT INTO learning_visits (id, person_id, track_id, lesson_id, opened_at, seen_at)
         VALUES ($1, $2, $3, $4, $5, $5) ON CONFLICT DO NOTHING`,
        [id, personId, trackId, lessonId, at],
      )
    },

    async touch({ id, personId, trackId, lessonId }, seconds, at) {
      const { rowCount } = await pool.query(
        `UPDATE learning_visits
         SET seconds = GREATEST(seconds, LEAST($5::int, $7::int,
               floor(extract(epoch FROM $6::timestamptz - opened_at))::int + $8::int)),
             seen_at = GREATEST(seen_at, $6::timestamptz)
         WHERE id = $1 AND person_id = $2 AND track_id = $3 AND lesson_id = $4`,
        [id, personId, trackId, lessonId, seconds, at, maxVisitSeconds, clockSlackSeconds],
      )
      return (rowCount ?? 0) > 0
    },

    async totals(personId) {
      const { rows } = await pool.query<TotalRow>(
        `SELECT person_id, track_id, lesson_id, count(*)::int AS opens, sum(seconds)::int AS seconds,
                min(opened_at) AS first_at, max(seen_at) AS last_at
         FROM learning_visits WHERE $1::uuid IS NULL OR person_id = $1::uuid
         GROUP BY person_id, track_id, lesson_id`,
        [personId ?? null],
      )
      return rows.map((row) => ({
        personId: row.person_id,
        trackId: row.track_id,
        lessonId: row.lesson_id,
        opens: row.opens,
        seconds: row.seconds,
        firstAt: row.first_at.toISOString(),
        lastAt: row.last_at.toISOString(),
      }))
    },
  }
}
