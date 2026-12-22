import type { Pool } from '../db/pool.js'
import { type Track, type TrackType, trackSchema } from './content.js'
import type { LessonCompletion } from './model.js'
import type { LearningRepository, TrackCompletion } from './repository.js'

type LessonRow = {
  person_id: string
  track_id: string
  lesson_id: string
  completed_at: Date
  first_try: number | null
}

type TrackCompletionRow = { id: string; person_id: string; track_id: string; completed_at: Date }

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const toLesson = (row: LessonRow): LessonCompletion => ({
  personId: row.person_id,
  trackId: row.track_id,
  lessonId: row.lesson_id,
  completedAt: row.completed_at.toISOString(),
  ...(row.first_try === null ? {} : { firstTry: row.first_try }),
})

const toTrackCompletion = (row: TrackCompletionRow): TrackCompletion => ({
  id: row.id,
  personId: row.person_id,
  trackId: row.track_id,
  completedAt: row.completed_at.toISOString(),
})

export async function writeTrackPositions(
  db: Pick<Pool, 'query'>,
  trackId: string,
  positionIds: readonly string[],
): Promise<void> {
  const { rowCount } = await db.query(
    `UPDATE learning_tracks SET updated_at = now(),
       content = jsonb_set(content, '{audience,positionIds}', to_jsonb($2::text[]))
     WHERE id = $1 AND content->'audience'->>'kind' = 'positions'`,
    [trackId, positionIds],
  )
  if (!rowCount) throw new Error('the track does not follow positions anymore')
}

export function createPostgresLearningRepository(
  pool: Pool,
  defaults: readonly Track[] = [],
): LearningRepository {
  return {
    async listTracks() {
      const { rows } = await pool.query<{ id: string; content: unknown }>(
        'SELECT id, content FROM learning_tracks ORDER BY created_at, id',
      )
      const stored = new Map(rows.map((row) => [row.id, trackSchema.parse(row.content)]))
      const tracks = defaults.map((track) => stored.get(track.id) ?? structuredClone(track))
      const known = new Set(defaults.map((track) => track.id))
      for (const [id, track] of stored) if (!known.has(id)) tracks.push(track)
      return tracks
    },

    async listTrackTypes() {
      const { rows } = await pool.query<TrackType>(
        'SELECT id, name FROM learning_track_types ORDER BY created_at, id',
      )
      return rows.map(({ id, name }) => ({ id, name }))
    },

    async addTrackType(type, createdBy) {
      await pool.query(
        `INSERT INTO learning_track_types (id, name, created_by) VALUES ($1, $2, $3)
         ON CONFLICT (lower(name)) DO NOTHING`,
        [type.id, type.name, createdBy],
      )
      const { rows } = await pool.query<TrackType>(
        'SELECT id, name FROM learning_track_types WHERE lower(name) = lower($1)',
        [type.name],
      )
      const row = rows[0]
      if (!row) throw new Error('track type was not stored')
      return { id: row.id, name: row.name }
    },

    async saveTrack(track) {
      await pool.query(
        `INSERT INTO learning_tracks (id, content) VALUES ($1, $2)
         ON CONFLICT (id) DO UPDATE SET content = EXCLUDED.content, updated_at = now()`,
        [track.id, track],
      )
    },

    async deleteDraft(trackId) {
      await pool.query("DELETE FROM learning_tracks WHERE id = $1 AND content->>'status' = 'draft'", [
        trackId,
      ])
    },

    async listLessonCompletions(personId) {
      if (personId !== undefined && !uuidPattern.test(personId)) return []
      const { rows } = await pool.query<LessonRow>(
        `SELECT * FROM learning_lesson_completions WHERE ($1::uuid IS NULL OR person_id = $1)
         ORDER BY completed_at, track_id, lesson_id`,
        [personId ?? null],
      )
      return rows.map(toLesson)
    },

    async addLessonCompletion(completion) {
      await pool.query(
        `INSERT INTO learning_lesson_completions (person_id, track_id, lesson_id, completed_at, first_try)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (person_id, track_id, lesson_id) DO UPDATE
           SET first_try = GREATEST(learning_lesson_completions.first_try, EXCLUDED.first_try)`,
        [
          completion.personId,
          completion.trackId,
          completion.lessonId,
          completion.completedAt,
          completion.firstTry ?? null,
        ],
      )
    },

    async addTrackCompletion(completion) {
      const inserted = await pool.query<TrackCompletionRow>(
        `INSERT INTO learning_track_completions (id, person_id, track_id, completed_at)
         VALUES ($1, $2, $3, $4) ON CONFLICT (person_id, track_id) DO NOTHING RETURNING *`,
        [completion.id, completion.personId, completion.trackId, completion.completedAt],
      )
      const row =
        inserted.rows[0] ??
        (
          await pool.query<TrackCompletionRow>(
            'SELECT * FROM learning_track_completions WHERE person_id = $1 AND track_id = $2',
            [completion.personId, completion.trackId],
          )
        ).rows[0]
      if (!row) throw new Error('track completion was not stored')
      return toTrackCompletion(row)
    },

    async listTrackCompletions(trackId) {
      const { rows } = await pool.query<TrackCompletionRow>(
        `SELECT * FROM learning_track_completions WHERE ($1::text IS NULL OR track_id = $1)
         ORDER BY completed_at, id`,
        [trackId ?? null],
      )
      return rows.map(toTrackCompletion)
    },
  }
}
