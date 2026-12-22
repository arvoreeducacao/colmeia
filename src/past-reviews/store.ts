import type { Pool } from '../db/pool.js'

export type CycleRow = { id: number; name: string; startsOn: string | null; endsOn: string | null }

export type ReviewRow = {
  id: number
  cycleId: number
  personId: string | null
  personSourceId: number
  personName: string
  released: boolean
}

export type FeedbackRow = {
  id: number
  giverId: string | null
  giverName: string
  receiverId: string | null
  receiverSourceId: number
  receiverName: string
  kind: 'positive' | 'constructive' | 'other'
  anonymous: boolean
  hiddenFromReceiver: boolean
  givenOn: string
}

export type SurveyRow = {
  id: number
  name: string
  startsOn: string | null
  endsOn: string | null
  answered: number
}

export type Sealed<T> = T & { content: string }

export type ImportRows = {
  cycles: CycleRow[]
  reviews: Sealed<ReviewRow>[]
  feedbacks: (FeedbackRow & { content: string | null })[]
  surveys: Sealed<SurveyRow>[]
}

const cycleColumns = `id, name, starts_on::text AS "startsOn", ends_on::text AS "endsOn"`
const reviewColumns = `id, cycle_id AS "cycleId", person_id AS "personId", person_source_id AS "personSourceId",
  person_name AS "personName", released`
const feedbackColumns = `id, giver_id AS "giverId", giver_name AS "giverName", receiver_id AS "receiverId",
  receiver_source_id AS "receiverSourceId", receiver_name AS "receiverName", kind, anonymous,
  hidden_from_receiver AS "hiddenFromReceiver", given_on::text AS "givenOn"`
const surveyColumns = `id, name, starts_on::text AS "startsOn", ends_on::text AS "endsOn", answered`

export class PastReviewStore {
  constructor(private readonly pool: Pool) {}

  async cycles(): Promise<CycleRow[]> {
    const { rows } = await this.pool.query<CycleRow>(
      `SELECT ${cycleColumns} FROM past_review_cycles ORDER BY ends_on DESC NULLS LAST, id DESC`,
    )
    return rows
  }

  async reviews(): Promise<ReviewRow[]> {
    const { rows } = await this.pool.query<ReviewRow>(`SELECT ${reviewColumns} FROM past_reviews`)
    return rows
  }

  async review(id: number): Promise<Sealed<ReviewRow> | undefined> {
    const { rows } = await this.pool.query<Sealed<ReviewRow>>(
      `SELECT ${reviewColumns}, content FROM past_reviews WHERE id = $1`,
      [id],
    )
    return rows[0]
  }

  async feedbacks(): Promise<(FeedbackRow & { hasText: boolean })[]> {
    const { rows } = await this.pool.query<FeedbackRow & { hasText: boolean }>(
      `SELECT ${feedbackColumns}, content IS NOT NULL AS "hasText" FROM past_feedbacks
       ORDER BY given_on DESC, id DESC`,
    )
    return rows
  }

  async feedback(id: number): Promise<(FeedbackRow & { content: string | null }) | undefined> {
    const { rows } = await this.pool.query<FeedbackRow & { content: string | null }>(
      `SELECT ${feedbackColumns}, content FROM past_feedbacks WHERE id = $1`,
      [id],
    )
    return rows[0]
  }

  async reviewsOf(personId: string): Promise<Sealed<ReviewRow>[]> {
    const { rows } = await this.pool.query<Sealed<ReviewRow>>(
      `SELECT ${reviewColumns}, content FROM past_reviews WHERE person_id = $1 ORDER BY id DESC`,
      [personId],
    )
    return rows
  }

  async feedbacksOf(personId: string): Promise<(FeedbackRow & { content: string | null })[]> {
    const { rows } = await this.pool.query<FeedbackRow & { content: string | null }>(
      `SELECT ${feedbackColumns}, content FROM past_feedbacks WHERE receiver_id = $1
       ORDER BY given_on DESC, id DESC`,
      [personId],
    )
    return rows
  }

  async surveys(): Promise<SurveyRow[]> {
    const { rows } = await this.pool.query<SurveyRow>(
      `SELECT ${surveyColumns} FROM past_surveys ORDER BY ends_on DESC NULLS LAST, id DESC`,
    )
    return rows
  }

  async survey(id: number): Promise<Sealed<SurveyRow> | undefined> {
    const { rows } = await this.pool.query<Sealed<SurveyRow>>(
      `SELECT ${surveyColumns}, content FROM past_surveys WHERE id = $1`,
      [id],
    )
    return rows[0]
  }

  async save(input: ImportRows): Promise<void> {
    const client = await this.pool.connect()
    try {
      await client.query('BEGIN')
      for (const row of input.cycles)
        await client.query(
          `INSERT INTO past_review_cycles (id, name, starts_on, ends_on) VALUES ($1, $2, $3, $4)
           ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, starts_on = EXCLUDED.starts_on,
             ends_on = EXCLUDED.ends_on, imported_at = now()`,
          [row.id, row.name, row.startsOn, row.endsOn],
        )
      for (const row of input.reviews)
        await client.query(
          `INSERT INTO past_reviews (id, cycle_id, person_id, person_source_id, person_name, released, content)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           ON CONFLICT (id) DO UPDATE SET cycle_id = EXCLUDED.cycle_id, person_id = EXCLUDED.person_id,
             person_source_id = EXCLUDED.person_source_id, person_name = EXCLUDED.person_name,
             released = EXCLUDED.released, content = EXCLUDED.content, imported_at = now()`,
          [row.id, row.cycleId, row.personId, row.personSourceId, row.personName, row.released, row.content],
        )
      for (const row of input.feedbacks)
        await client.query(
          `INSERT INTO past_feedbacks (id, giver_id, giver_name, receiver_id, receiver_source_id,
             receiver_name, kind, anonymous, hidden_from_receiver, given_on, content)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
           ON CONFLICT (id) DO UPDATE SET giver_id = EXCLUDED.giver_id, giver_name = EXCLUDED.giver_name,
             receiver_id = EXCLUDED.receiver_id, receiver_source_id = EXCLUDED.receiver_source_id,
             receiver_name = EXCLUDED.receiver_name, kind = EXCLUDED.kind, anonymous = EXCLUDED.anonymous,
             hidden_from_receiver = EXCLUDED.hidden_from_receiver,
             given_on = EXCLUDED.given_on, content = EXCLUDED.content, imported_at = now()`,
          [
            row.id,
            row.giverId,
            row.giverName,
            row.receiverId,
            row.receiverSourceId,
            row.receiverName,
            row.kind,
            row.anonymous,
            row.hiddenFromReceiver,
            row.givenOn,
            row.content,
          ],
        )
      for (const row of input.surveys)
        await client.query(
          `INSERT INTO past_surveys (id, name, starts_on, ends_on, answered, content)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, starts_on = EXCLUDED.starts_on,
             ends_on = EXCLUDED.ends_on, answered = EXCLUDED.answered, content = EXCLUDED.content,
             imported_at = now()`,
          [row.id, row.name, row.startsOn, row.endsOn, row.answered, row.content],
        )
      await client.query('COMMIT')
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }
  }
}
