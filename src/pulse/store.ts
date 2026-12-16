import type { Pool } from '../db/pool.js'
import type { Question, SurveyKind } from './model.js'

export type SurveyStatus = 'draft' | 'open' | 'closed'

export type SurveyRow = {
  id: string
  kind: SurveyKind
  name: string
  questions: Question[]
  teamIds: string[] | null
  opensOn: string
  closesOn: string
  status: SurveyStatus
  createdBy: string
  createdAt: string
  openedAt: string | null
  closedAt: string | null
  themesAt: string | null
}

export type InviteStatus =
  'pending' | 'unreachable' | 'asked' | 'answering' | 'confirming' | 'answered' | 'closed'

export type InviteRow = {
  id: string
  surveyId: string
  personId: string
  teamId: string | null
  status: InviteStatus
  batch: number
  followUps: number
  draft: string | null
  askedAt: string | null
  answeredAt: string | null
}

export type AnswerRow = {
  id: string
  surveyId: string
  teamId: string | null
  identifiedPersonId: string | null
  content: string
}

export type ThemeRow = {
  surveyId: string
  groupKey: string
  answers: number
  content: string
  readAt: string
}

type SurveyRecord = {
  id: string
  kind: SurveyKind
  name: string
  questions: Question[]
  team_ids: string[] | null
  opens_on: string
  closes_on: string
  status: SurveyStatus
  created_by: string
  created_at: Date
  opened_at: Date | null
  closed_at: Date | null
  themes_at: Date | null
}

type InviteRecord = {
  id: string
  survey_id: string
  person_id: string
  team_id: string | null
  status: InviteStatus
  batch: number
  follow_ups: number
  draft: string | null
  asked_at: Date | null
  answered_at: Date | null
}

const iso = (value: Date | null) => (value ? value.toISOString() : null)

const SURVEY_COLUMNS = `id, kind, name, questions, team_ids, to_char(opens_on, 'YYYY-MM-DD') AS opens_on,
  to_char(closes_on, 'YYYY-MM-DD') AS closes_on, status, created_by, created_at, opened_at, closed_at, themes_at`

const surveyFromRecord = (row: SurveyRecord): SurveyRow => ({
  id: row.id,
  kind: row.kind,
  name: row.name,
  questions: row.questions,
  teamIds: row.team_ids,
  opensOn: row.opens_on,
  closesOn: row.closes_on,
  status: row.status,
  createdBy: row.created_by,
  createdAt: row.created_at.toISOString(),
  openedAt: iso(row.opened_at),
  closedAt: iso(row.closed_at),
  themesAt: iso(row.themes_at),
})

const inviteFromRecord = (row: InviteRecord): InviteRow => ({
  id: row.id,
  surveyId: row.survey_id,
  personId: row.person_id,
  teamId: row.team_id,
  status: row.status,
  batch: row.batch,
  followUps: row.follow_ups,
  draft: row.draft,
  askedAt: iso(row.asked_at),
  answeredAt: iso(row.answered_at),
})

export type SurveyWrite = {
  kind: SurveyKind
  name: string
  questions: Question[]
  teamIds: string[] | null
  opensOn: string
  closesOn: string
}

export class PulseStore {
  constructor(private readonly pool: Pool) {}

  async createSurvey(id: string, createdBy: string, survey: SurveyWrite): Promise<SurveyRow> {
    const { rows } = await this.pool.query<SurveyRecord>(
      `INSERT INTO pulse_surveys (id, kind, name, questions, team_ids, opens_on, closes_on, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING ${SURVEY_COLUMNS}`,
      [
        id,
        survey.kind,
        survey.name,
        JSON.stringify(survey.questions),
        survey.teamIds,
        survey.opensOn,
        survey.closesOn,
        createdBy,
      ],
    )
    return surveyFromRecord(rows[0] as SurveyRecord)
  }

  async updateDraft(id: string, survey: SurveyWrite): Promise<SurveyRow | undefined> {
    const { rows } = await this.pool.query<SurveyRecord>(
      `UPDATE pulse_surveys SET kind = $2, name = $3, questions = $4, team_ids = $5, opens_on = $6, closes_on = $7
       WHERE id = $1 AND status = 'draft' RETURNING ${SURVEY_COLUMNS}`,
      [
        id,
        survey.kind,
        survey.name,
        JSON.stringify(survey.questions),
        survey.teamIds,
        survey.opensOn,
        survey.closesOn,
      ],
    )
    return rows[0] ? surveyFromRecord(rows[0]) : undefined
  }

  async deleteDraft(id: string): Promise<boolean> {
    const result = await this.pool.query("DELETE FROM pulse_surveys WHERE id = $1 AND status = 'draft'", [id])
    return (result.rowCount ?? 0) > 0
  }

  async survey(id: string): Promise<SurveyRow | undefined> {
    const { rows } = await this.pool.query<SurveyRecord>(
      `SELECT ${SURVEY_COLUMNS} FROM pulse_surveys WHERE id = $1`,
      [id],
    )
    return rows[0] ? surveyFromRecord(rows[0]) : undefined
  }

  async surveys(filter: { status?: SurveyStatus } = {}): Promise<SurveyRow[]> {
    const { rows } = await this.pool.query<SurveyRecord>(
      `SELECT ${SURVEY_COLUMNS} FROM pulse_surveys WHERE ($1::text IS NULL OR status = $1)
       ORDER BY opens_on DESC, created_at DESC`,
      [filter.status ?? null],
    )
    return rows.map(surveyFromRecord)
  }

  async open(
    id: string,
    invites: readonly { id: string; personId: string; teamId: string | null }[],
  ): Promise<boolean> {
    const client = await this.pool.connect()
    try {
      await client.query('BEGIN')
      const opened = await client.query(
        "UPDATE pulse_surveys SET status = 'open', opened_at = now() WHERE id = $1 AND status = 'draft'",
        [id],
      )
      if ((opened.rowCount ?? 0) === 0) {
        await client.query('ROLLBACK')
        return false
      }
      if (invites.length > 0) {
        await client.query(
          `INSERT INTO pulse_invites (id, survey_id, person_id, team_id)
           SELECT unnest($1::uuid[]), $2, unnest($3::uuid[]), unnest($4::uuid[])`,
          [
            invites.map((invite) => invite.id),
            id,
            invites.map((invite) => invite.personId),
            invites.map((invite) => invite.teamId),
          ],
        )
      }
      await client.query('COMMIT')
      return true
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }
  }

  async markClosed(id: string): Promise<boolean> {
    const result = await this.pool.query(
      "UPDATE pulse_surveys SET status = 'closed', closed_at = now() WHERE id = $1 AND status = 'open'",
      [id],
    )
    return (result.rowCount ?? 0) > 0
  }

  async invite(id: string): Promise<InviteRow | undefined> {
    const { rows } = await this.pool.query<InviteRecord>('SELECT * FROM pulse_invites WHERE id = $1', [id])
    return rows[0] ? inviteFromRecord(rows[0]) : undefined
  }

  async invites(surveyId: string, statuses?: readonly InviteStatus[]): Promise<InviteRow[]> {
    const { rows } = await this.pool.query<InviteRecord>(
      `SELECT * FROM pulse_invites WHERE survey_id = $1 AND ($2::text[] IS NULL OR status = ANY($2))
       ORDER BY id`,
      [surveyId, statuses ?? null],
    )
    return rows.map(inviteFromRecord)
  }

  async inviteCounts(
    surveyId: string,
  ): Promise<{ teamId: string | null; status: InviteStatus; count: number }[]> {
    const { rows } = await this.pool.query<{ team_id: string | null; status: InviteStatus; count: string }>(
      `SELECT team_id, status, count(*) AS count FROM pulse_invites WHERE survey_id = $1
       GROUP BY team_id, status`,
      [surveyId],
    )
    return rows.map((row) => ({ teamId: row.team_id, status: row.status, count: Number(row.count) }))
  }

  async moveInvite(
    id: string,
    from: readonly InviteStatus[],
    change: {
      status?: InviteStatus
      batch?: number
      followUps?: number
      draft?: string | null
      askedAt?: Date
    },
  ): Promise<boolean> {
    const result = await this.pool.query(
      `UPDATE pulse_invites SET
         status = COALESCE($3, status),
         batch = COALESCE($4, batch),
         follow_ups = COALESCE($5, follow_ups),
         draft = CASE WHEN $6 THEN $7 ELSE draft END,
         asked_at = COALESCE($8, asked_at)
       WHERE id = $1 AND status = ANY($2)`,
      [
        id,
        from,
        change.status ?? null,
        change.batch ?? null,
        change.followUps ?? null,
        change.draft !== undefined,
        change.draft ?? null,
        change.askedAt ?? null,
      ],
    )
    return (result.rowCount ?? 0) > 0
  }

  async submit(
    invite: Pick<InviteRow, 'id' | 'surveyId' | 'teamId'>,
    from: readonly InviteStatus[],
    answer: { id: string; identifiedPersonId: string | null; content: string },
  ): Promise<boolean> {
    const client = await this.pool.connect()
    try {
      await client.query('BEGIN')
      const moved = await client.query(
        `UPDATE pulse_invites SET status = 'answered', draft = NULL, answered_at = now()
         WHERE id = $1 AND status = ANY($2)`,
        [invite.id, from],
      )
      if ((moved.rowCount ?? 0) === 0) {
        await client.query('ROLLBACK')
        return false
      }
      await client.query(
        `INSERT INTO pulse_answers (id, survey_id, team_id, identified_person_id, content)
         VALUES ($1, $2, $3, $4, $5)`,
        [answer.id, invite.surveyId, invite.teamId, answer.identifiedPersonId, answer.content],
      )
      await client.query('COMMIT')
      return true
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }
  }

  async closeInvites(surveyId: string): Promise<void> {
    await this.pool.query(
      `UPDATE pulse_invites SET status = 'closed', draft = NULL
       WHERE survey_id = $1 AND status NOT IN ('answered', 'closed')`,
      [surveyId],
    )
  }

  async answers(surveyId: string): Promise<AnswerRow[]> {
    const { rows } = await this.pool.query<{
      id: string
      survey_id: string
      team_id: string | null
      identified_person_id: string | null
      content: string
    }>('SELECT * FROM pulse_answers WHERE survey_id = $1 ORDER BY id', [surveyId])
    return rows.map((row) => ({
      id: row.id,
      surveyId: row.survey_id,
      teamId: row.team_id,
      identifiedPersonId: row.identified_person_id,
      content: row.content,
    }))
  }

  async saveThemes(
    surveyId: string,
    themes: readonly { groupKey: string; answers: number; content: string }[],
  ): Promise<void> {
    const client = await this.pool.connect()
    try {
      await client.query('BEGIN')
      await client.query('DELETE FROM pulse_themes WHERE survey_id = $1', [surveyId])
      for (const theme of themes) {
        await client.query(
          'INSERT INTO pulse_themes (survey_id, group_key, answers, content) VALUES ($1, $2, $3, $4)',
          [surveyId, theme.groupKey, theme.answers, theme.content],
        )
      }
      await client.query('UPDATE pulse_surveys SET themes_at = now() WHERE id = $1', [surveyId])
      await client.query('COMMIT')
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }
  }

  async themes(surveyId: string): Promise<ThemeRow[]> {
    const { rows } = await this.pool.query<{
      survey_id: string
      group_key: string
      answers: number
      content: string
      read_at: Date
    }>('SELECT * FROM pulse_themes WHERE survey_id = $1', [surveyId])
    return rows.map((row) => ({
      surveyId: row.survey_id,
      groupKey: row.group_key,
      answers: row.answers,
      content: row.content,
      readAt: row.read_at.toISOString(),
    }))
  }
}
