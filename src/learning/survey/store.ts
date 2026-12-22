import type { Pool } from '../../db/pool.js'
import type { Reader } from '../../security/audit.js'
import type { FieldVault, SealedRef } from '../../security/vault.js'
import { type SurveyAnswer, type SurveyTheme, surveyValuesSchema } from './model.js'

export type SurveyLesson = { trackId: string; lessonId: string }
export type StoredThemes = { count: number; themes: SurveyTheme[] }
export type Reminder = SurveyLesson & { personId: string; sentAt: string }

export type SurveyStore = {
  save(answer: SurveyAnswer): Promise<void>
  answered(lesson: SurveyLesson): Promise<Map<string, string>>
  answers(reader: Reader, lesson: SurveyLesson): Promise<SurveyAnswer[]>
  themes(reader: Reader, lesson: SurveyLesson): Promise<StoredThemes | null>
  saveThemes(lesson: SurveyLesson, themes: StoredThemes): Promise<void>
  reminders(lesson: SurveyLesson): Promise<Reminder[]>
  addReminder(reminder: Reminder, sentBy: string | null): Promise<boolean>
}

const same = (left: SurveyLesson, right: SurveyLesson) =>
  left.trackId === right.trackId && left.lessonId === right.lessonId

export class InMemorySurveyStore implements SurveyStore {
  private readonly saved: SurveyAnswer[] = []
  private readonly read: (SurveyLesson & StoredThemes)[] = []
  private readonly sent: Reminder[] = []

  async save(answer: SurveyAnswer) {
    if (!this.saved.some((item) => same(item, answer) && item.personId === answer.personId))
      this.saved.push(structuredClone(answer))
  }

  async answered(lesson: SurveyLesson) {
    return new Map(
      this.saved.filter((item) => same(item, lesson)).map((item) => [item.personId, item.answeredAt]),
    )
  }

  async answers(_reader: Reader, lesson: SurveyLesson) {
    return this.saved.filter((item) => same(item, lesson)).map((item) => structuredClone(item))
  }

  async themes(_reader: Reader, lesson: SurveyLesson) {
    const found = this.read.findLast((item) => same(item, lesson))
    return found ? { count: found.count, themes: found.themes } : null
  }

  async saveThemes({ trackId, lessonId }: SurveyLesson, themes: StoredThemes) {
    this.read.push({ trackId, lessonId, ...themes })
  }

  async reminders(lesson: SurveyLesson) {
    return this.sent.filter((item) => same(item, lesson))
  }

  async addReminder(reminder: Reminder) {
    const known = this.sent.some(
      (item) =>
        same(item, reminder) && item.personId === reminder.personId && item.sentAt === reminder.sentAt,
    )
    if (!known) this.sent.push(reminder)
    return !known
  }
}

type AnswerRow = { person_id: string; answers: string; answered_at: Date }

const answersRef = (personId: string, lesson: SurveyLesson): SealedRef => ({
  subject: { kind: 'person', id: personId },
  field: 'onboarding_survey',
  tier: 'development',
  scope: `${lesson.trackId}:${lesson.lessonId}`,
})

const themesRef = (id: string): SealedRef => ({
  subject: { kind: 'survey', id },
  field: 'onboarding_survey_themes',
  tier: 'development',
})

export function createPostgresSurveyStore(pool: Pool, vault: FieldVault): SurveyStore {
  return {
    async save({ personId, values, answeredAt, ...lesson }) {
      const sealed = await vault.seal(answersRef(personId, lesson), JSON.stringify(values))
      await pool.query(
        `INSERT INTO learning_survey_answers (person_id, track_id, lesson_id, answers, answered_at)
         VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING`,
        [personId, lesson.trackId, lesson.lessonId, sealed, answeredAt],
      )
    },

    async answered(lesson) {
      const { rows } = await pool.query<Pick<AnswerRow, 'person_id' | 'answered_at'>>(
        'SELECT person_id, answered_at FROM learning_survey_answers WHERE track_id = $1 AND lesson_id = $2',
        [lesson.trackId, lesson.lessonId],
      )
      return new Map(rows.map((row) => [row.person_id, row.answered_at.toISOString()]))
    },

    async answers(reader, { trackId, lessonId }) {
      const { rows } = await pool.query<AnswerRow>(
        `SELECT person_id, answers, answered_at FROM learning_survey_answers
         WHERE track_id = $1 AND lesson_id = $2 ORDER BY answered_at DESC, person_id`,
        [trackId, lessonId],
      )
      const opened = await vault.read(
        reader,
        rows.map((row) => ({ ...answersRef(row.person_id, { trackId, lessonId }), sealed: row.answers })),
      )
      return rows.map((row, index) => ({
        personId: row.person_id,
        trackId,
        lessonId,
        values: surveyValuesSchema.parse(JSON.parse(opened[index] ?? '{}')),
        answeredAt: row.answered_at.toISOString(),
      }))
    },

    async themes(reader, lesson) {
      const { rows } = await pool.query<{ id: string; answer_count: number; themes: string }>(
        'SELECT id, answer_count, themes FROM learning_survey_themes WHERE track_id = $1 AND lesson_id = $2',
        [lesson.trackId, lesson.lessonId],
      )
      const row = rows[0]
      if (!row) return null
      const opened = await vault.readOne(reader, { ...themesRef(row.id), sealed: row.themes })
      return { count: row.answer_count, themes: JSON.parse(opened ?? '[]') as SurveyTheme[] }
    },

    async saveThemes(lesson, { count, themes }) {
      const id = crypto.randomUUID()
      await pool.query(
        `INSERT INTO learning_survey_themes (id, track_id, lesson_id, answer_count, themes)
         VALUES ($1, $2, $3, $4, $5) ON CONFLICT (track_id, lesson_id) DO UPDATE
         SET id = EXCLUDED.id, answer_count = EXCLUDED.answer_count, themes = EXCLUDED.themes, created_at = now()`,
        [id, lesson.trackId, lesson.lessonId, count, await vault.seal(themesRef(id), JSON.stringify(themes))],
      )
    },

    async reminders({ trackId, lessonId }) {
      const { rows } = await pool.query<{ person_id: string; sent_at: Date }>(
        `SELECT person_id, sent_at FROM learning_reminders
         WHERE track_id = $1 AND lesson_id = $2 ORDER BY sent_at`,
        [trackId, lessonId],
      )
      return rows.map((row) => ({
        personId: row.person_id,
        trackId,
        lessonId,
        sentAt: row.sent_at.toISOString(),
      }))
    },

    async addReminder({ personId, trackId, lessonId, sentAt }, sentBy) {
      const { rowCount } = await pool.query(
        `INSERT INTO learning_reminders (person_id, track_id, lesson_id, sent_by, sent_at)
         VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING`,
        [personId, trackId, lessonId, sentBy, sentAt],
      )
      return (rowCount ?? 0) > 0
    },
  }
}
