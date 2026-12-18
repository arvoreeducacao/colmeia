import { randomUUID } from 'node:crypto'
import type { Pool } from '../db/pool.js'
import type { RubricDefinition } from './rubric.js'

export const conversationChannels = ['meeting', 'chat'] as const
export type ConversationChannel = (typeof conversationChannels)[number]

export const conversationKinds = ['one_on_one', 'results_meeting', 'other'] as const
export type ConversationKind = (typeof conversationKinds)[number]

export type RubricVersion = {
  version: number
  definition: RubricDefinition
  source: 'starter' | 'agent' | 'person'
  savedBy: string | null
  savedAt: string
  publishedBy: string | null
  publishedAt: string | null
  effectiveFrom: string | null
}

export type ConversationRow = {
  id: string
  source: string
  externalId: string
  channel: ConversationChannel
  kind: ConversationKind
  leaderId: string | null
  personId: string | null
  participantIds: string[]
  heldAt: string
  minutes: number | null
  link: string | null
  rubricVersion: number | null
  signals: string | null
  conductJudgeVersion: number | null
}

export type FeedbackRow = {
  id: string
  conversationId: string
  position: number
  giverId: string
  receiverId: string
  givenAt: string
  content: string
}

export type AlertRow = {
  id: string
  conversationId: string
  kind: 'conduct'
  atSecond: number
  raisedAt: string
  seenBy: string | null
  seenAt: string | null
  caseId: string | null
  detail: string | null
}

export type NewAlert = {
  id: string
  atSecond: number
  caseId: string | null
  detail: string | null
  carry?: string | null
}

export type NoticePair = { leaderId: string; personId: string; since: string }

export type Notice = NoticePair & { recipientId: string }

export type Contact = {
  leaderId: string
  personId: string
  heldAt: string
  channel: ConversationChannel | 'note'
  kind: ConversationKind
}

export type ContactMoment = Pick<Contact, 'leaderId' | 'personId' | 'heldAt'>

export const noteKinds = ['conversation', 'feedback'] as const
export type NoteKind = (typeof noteKinds)[number]

export type NoteRow = {
  id: string
  personId: string
  heldWith: string | null
  heldOn: string
  kind: NoteKind
  content: string
  writtenBy: string
  writtenAt: string
  updatedAt: string
}

export type NoteInput = Pick<NoteRow, 'personId' | 'heldWith' | 'heldOn' | 'kind'>

type NoteRowDb = {
  id: string
  person_id: string
  held_with: string | null
  held_on: string
  kind: NoteKind
  content: string
  written_by: string
  written_at: Date
  updated_at: Date
}

const noteFromRow = (row: NoteRowDb): NoteRow => ({
  id: row.id,
  personId: row.person_id,
  heldWith: row.held_with,
  heldOn: row.held_on,
  kind: row.kind,
  content: row.content,
  writtenBy: row.written_by,
  writtenAt: row.written_at.toISOString(),
  updatedAt: row.updated_at.toISOString(),
})

const noteColumns = `id, person_id, held_with, to_char(held_on, 'YYYY-MM-DD') AS held_on, kind, content, written_by,
  written_at, updated_at`

type RubricRowDb = {
  version: number
  definition: RubricDefinition
  source: RubricVersion['source']
  saved_by: string | null
  saved_at: Date
  published_by: string | null
  published_at: Date | null
  effective_from: string | null
}

type ConversationRowDb = {
  id: string
  source: string
  external_id: string
  channel: ConversationChannel
  kind: ConversationKind
  leader_id: string | null
  person_id: string | null
  participant_ids: string[]
  held_at: Date
  minutes: number | null
  link: string | null
  rubric_version: number | null
  signals: string | null
  conduct_judge_version: number | null
}

type FeedbackRowDb = {
  id: string
  conversation_id: string
  position: number
  giver_id: string
  receiver_id: string
  given_at: Date
  content: string
}

const rubricFromRow = (row: RubricRowDb): RubricVersion => ({
  version: row.version,
  definition: row.definition,
  source: row.source,
  savedBy: row.saved_by,
  savedAt: row.saved_at.toISOString(),
  publishedBy: row.published_by,
  publishedAt: row.published_at?.toISOString() ?? null,
  effectiveFrom: row.effective_from,
})

const conversationFromRow = (row: ConversationRowDb): ConversationRow => ({
  id: row.id,
  source: row.source,
  externalId: row.external_id,
  channel: row.channel,
  kind: row.kind,
  leaderId: row.leader_id,
  personId: row.person_id,
  participantIds: row.participant_ids,
  heldAt: row.held_at.toISOString(),
  minutes: row.minutes,
  link: row.link,
  rubricVersion: row.rubric_version,
  signals: row.signals,
  conductJudgeVersion: row.conduct_judge_version,
})

const feedbackFromRow = (row: FeedbackRowDb): FeedbackRow => ({
  id: row.id,
  conversationId: row.conversation_id,
  position: row.position,
  giverId: row.giver_id,
  receiverId: row.receiver_id,
  givenAt: row.given_at.toISOString(),
  content: row.content,
})

export type NewConversation = Omit<ConversationRow, 'id' | 'signals'> & { receivedAt?: string }

const BACKFILL_LAG = `interval '7 days'`
const SEEN_AT = `CASE WHEN c.received_at - c.held_at > ${BACKFILL_LAG} THEN c.received_at ELSE c.held_at END`

export class ConversationStore {
  constructor(private readonly pool: Pool) {}

  async rubricVersions(): Promise<RubricVersion[]> {
    const { rows } = await this.pool.query<RubricRowDb>(
      `SELECT version, definition, source, saved_by, saved_at, published_by, published_at,
         to_char(effective_from, 'YYYY-MM-DD') AS effective_from
       FROM conversation_rubric_versions ORDER BY version DESC`,
    )
    return rows.map(rubricFromRow)
  }

  async saveDraft(definition: RubricDefinition, source: RubricVersion['source'], savedBy: string | null) {
    const client = await this.pool.connect()
    try {
      await client.query('BEGIN')
      await client.query('LOCK TABLE conversation_rubric_versions IN EXCLUSIVE MODE')
      const { rows } = await client.query<{ version: number; published_at: Date | null }>(
        'SELECT version, published_at FROM conversation_rubric_versions ORDER BY version DESC LIMIT 1',
      )
      const latest = rows[0]
      if (latest && latest.published_at === null) {
        await client.query(
          `UPDATE conversation_rubric_versions SET definition = $2, source = $3, saved_by = $4, saved_at = now()
           WHERE version = $1`,
          [latest.version, JSON.stringify(definition), source, savedBy],
        )
      } else {
        await client.query(
          `INSERT INTO conversation_rubric_versions (version, definition, source, saved_by)
           VALUES ($1, $2, $3, $4)`,
          [(latest?.version ?? 0) + 1, JSON.stringify(definition), source, savedBy],
        )
      }
      await client.query('COMMIT')
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }
  }

  async publishDraft(publishedBy: string, effectiveFrom: string): Promise<number | null> {
    const { rows } = await this.pool.query<{ version: number }>(
      `UPDATE conversation_rubric_versions SET published_by = $1, published_at = now(), effective_from = $2
       WHERE version = (SELECT max(version) FROM conversation_rubric_versions) AND published_at IS NULL
       RETURNING version`,
      [publishedBy, effectiveFrom],
    )
    return rows[0]?.version ?? null
  }

  async saveClimate(input: {
    conversationId: string
    teamId: string | null
    heldOn: string
    kind: ConversationKind
    sentiment: number
    themes: readonly string[]
  }): Promise<void> {
    await this.pool.query(
      `INSERT INTO conversation_climate (conversation_id, team_id, held_on, kind, sentiment, themes)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (conversation_id) DO UPDATE SET team_id = $2, held_on = $3, kind = $4, sentiment = $5,
         themes = $6, created_at = now()`,
      [input.conversationId, input.teamId, input.heldOn, input.kind, input.sentiment, [...input.themes]],
    )
  }

  async findConversation(source: string, externalId: string): Promise<ConversationRow | undefined> {
    const { rows } = await this.pool.query<ConversationRowDb>(
      'SELECT * FROM conversations WHERE source = $1 AND external_id = $2',
      [source, externalId],
    )
    return rows[0] ? conversationFromRow(rows[0]) : undefined
  }

  async saveConversation(
    input: NewConversation,
    seal: (id: string) => Promise<string | null>,
    feedbacks: (id: string) => Promise<Omit<FeedbackRow, 'id' | 'conversationId'>[]>,
    alerts: readonly NewAlert[],
    conductJudgeVersion: number | null = null,
  ): Promise<{ conversation: ConversationRow; created: boolean; feedbacks: FeedbackRow[] }> {
    const existing = await this.findConversation(input.source, input.externalId)
    const id = existing?.id ?? randomUUID()
    const signals = await seal(id)
    const sealedFeedbacks = await feedbacks(id)
    const client = await this.pool.connect()
    try {
      await client.query('BEGIN')
      const { rows } = await client.query<ConversationRowDb>(
        `INSERT INTO conversations (id, source, external_id, channel, kind, leader_id, person_id, participant_ids,
           held_at, minutes, link, rubric_version, signals, received_at, conduct_judge_version)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, COALESCE($14::timestamptz, now()), $15)
         ON CONFLICT (source, external_id) DO UPDATE SET channel = $4, kind = $5, leader_id = $6, person_id = $7,
           participant_ids = $8, held_at = $9, minutes = $10, link = $11, rubric_version = $12, signals = $13,
           conduct_judge_version = COALESCE($15, conversations.conduct_judge_version)
         RETURNING *`,
        [
          id,
          input.source,
          input.externalId,
          input.channel,
          input.kind,
          input.leaderId,
          input.personId,
          input.participantIds,
          input.heldAt,
          input.minutes,
          input.link,
          input.rubricVersion,
          signals,
          input.receivedAt ?? null,
          conductJudgeVersion,
        ],
      )
      const stored = conversationFromRow(rows[0] as ConversationRowDb)
      await client.query('DELETE FROM conversation_feedbacks WHERE conversation_id = $1', [stored.id])
      const savedFeedbacks: FeedbackRow[] = []
      for (const feedback of sealedFeedbacks) {
        const feedbackId = randomUUID()
        await client.query(
          `INSERT INTO conversation_feedbacks (id, conversation_id, position, giver_id, receiver_id, given_at, content)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [
            feedbackId,
            stored.id,
            feedback.position,
            feedback.giverId,
            feedback.receiverId,
            feedback.givenAt,
            feedback.content,
          ],
        )
        savedFeedbacks.push({ ...feedback, id: feedbackId, conversationId: stored.id })
      }
      const alerted = existing
        ? ((
            await client.query('SELECT 1 FROM conversation_alerts WHERE conversation_id = $1 LIMIT 1', [
              stored.id,
            ])
          ).rowCount ?? 0) > 0
        : false
      for (const alert of alerted ? [] : alerts) {
        await client.query(
          `INSERT INTO conversation_alerts (id, conversation_id, kind, at_second, case_id, detail)
           VALUES ($1, $2, 'conduct', $3, $4, $5)
           ON CONFLICT (conversation_id, kind, at_second) DO NOTHING`,
          [alert.id, stored.id, alert.atSecond, alert.caseId, alert.detail],
        )
      }
      await client.query('COMMIT')
      return { conversation: stored, created: !existing, feedbacks: savedFeedbacks }
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }
  }

  async getConversation(id: string): Promise<ConversationRow | undefined> {
    const { rows } = await this.pool.query<ConversationRowDb>('SELECT * FROM conversations WHERE id = $1', [
      id,
    ])
    return rows[0] ? conversationFromRow(rows[0]) : undefined
  }

  async participantsOf(ids: readonly string[]): Promise<Map<string, string[]>> {
    if (ids.length === 0) return new Map()
    const { rows } = await this.pool.query<{ id: string; participant_ids: string[] }>(
      'SELECT id, participant_ids FROM conversations WHERE id = ANY($1)',
      [ids],
    )
    return new Map(rows.map((row) => [row.id, row.participant_ids]))
  }

  async ledBy(leaderIds: readonly string[], from: string, to: string): Promise<ConversationRow[]> {
    if (leaderIds.length === 0) return []
    const { rows } = await this.pool.query<ConversationRowDb>(
      `SELECT * FROM conversations
       WHERE leader_id = ANY($1) AND kind IN ('one_on_one', 'results_meeting') AND held_at >= $2 AND held_at < $3
       ORDER BY held_at DESC`,
      [leaderIds, from, to],
    )
    return rows.map(conversationFromRow)
  }

  async withPerson(personId: string, from: string, to: string): Promise<ConversationRow[]> {
    const { rows } = await this.pool.query<ConversationRowDb>(
      `SELECT * FROM conversations
       WHERE $1 = ANY(participant_ids) AND kind IN ('one_on_one', 'results_meeting') AND held_at >= $2 AND held_at < $3
       ORDER BY held_at DESC`,
      [personId, from, to],
    )
    return rows.map(conversationFromRow)
  }

  async feedbacksGivenBy(giverIds: readonly string[], from: string, to: string): Promise<FeedbackRow[]> {
    if (giverIds.length === 0) return []
    const { rows } = await this.pool.query<FeedbackRowDb>(
      `SELECT * FROM conversation_feedbacks WHERE giver_id = ANY($1) AND given_at >= $2 AND given_at < $3
       ORDER BY given_at DESC, position`,
      [giverIds, from, to],
    )
    return rows.map(feedbackFromRow)
  }

  async feedbacksOfConversations(ids: readonly string[]): Promise<FeedbackRow[]> {
    if (ids.length === 0) return []
    const { rows } = await this.pool.query<FeedbackRowDb>(
      'SELECT * FROM conversation_feedbacks WHERE conversation_id = ANY($1) ORDER BY given_at, position',
      [ids],
    )
    return rows.map(feedbackFromRow)
  }

  async feedbacksReceivedBy(receiverId: string, from: string, to: string): Promise<FeedbackRow[]> {
    const { rows } = await this.pool.query<FeedbackRowDb>(
      `SELECT * FROM conversation_feedbacks WHERE receiver_id = $1 AND given_at >= $2 AND given_at < $3
       ORDER BY given_at DESC, position`,
      [receiverId, from, to],
    )
    return rows.map(feedbackFromRow)
  }

  async lastContacts(leaderIds: readonly string[], before: string): Promise<Contact[]> {
    if (leaderIds.length === 0) return []
    const { rows } = await this.pool.query<{
      leader_id: string
      person_id: string
      held_at: Date
      channel: Contact['channel']
      kind: ConversationKind
    }>(
      `SELECT DISTINCT ON (leader_id, person_id) leader_id, person_id, held_at, channel, kind FROM (
         SELECT l.id AS leader_id, r.id AS person_id, c.held_at, c.channel, c.kind
         FROM conversations c
         CROSS JOIN LATERAL unnest(c.participant_ids) AS l(id)
         CROSS JOIN LATERAL unnest(c.participant_ids) AS r(id)
         WHERE l.id = ANY($1) AND r.id <> l.id AND c.held_at < $2
         UNION ALL
         SELECT n.held_with, n.person_id, (n.held_on + time '12:00') AT TIME ZONE 'UTC', 'note', 'other'
         FROM conversation_notes n
         WHERE n.held_with = ANY($1) AND (n.held_on + time '12:00') AT TIME ZONE 'UTC' < $2
       ) contacts
       ORDER BY leader_id, person_id, held_at DESC`,
      [leaderIds, before],
    )
    return rows.map((row) => ({
      leaderId: row.leader_id,
      personId: row.person_id,
      heldAt: row.held_at.toISOString(),
      channel: row.channel,
      kind: row.kind,
    }))
  }

  async lastNoticeContacts(
    leaderIds: readonly string[],
    before: string,
  ): Promise<{ leaderId: string; personId: string; at: string }[]> {
    if (leaderIds.length === 0) return []
    const { rows } = await this.pool.query<{ leader_id: string; person_id: string; at: Date }>(
      `SELECT leader_id, person_id, max(at) AS at FROM (
         SELECT l.id AS leader_id, r.id AS person_id, ${SEEN_AT} AS at
         FROM conversations c
         CROSS JOIN LATERAL unnest(c.participant_ids) AS l(id)
         CROSS JOIN LATERAL unnest(c.participant_ids) AS r(id)
         WHERE l.id = ANY($1) AND r.id <> l.id AND c.held_at < $2
         UNION ALL
         SELECT n.held_with, n.person_id, (n.held_on + time '12:00') AT TIME ZONE 'UTC'
         FROM conversation_notes n
         WHERE n.held_with = ANY($1) AND (n.held_on + time '12:00') AT TIME ZONE 'UTC' < $2
       ) contacts
       GROUP BY leader_id, person_id`,
      [leaderIds, before],
    )
    return rows.map((row) => ({
      leaderId: row.leader_id,
      personId: row.person_id,
      at: row.at.toISOString(),
    }))
  }

  async contactsBetween(leaderIds: readonly string[], from: string, to: string): Promise<ContactMoment[]> {
    if (leaderIds.length === 0) return []
    const { rows } = await this.pool.query<{ leader_id: string; person_id: string; held_at: Date }>(
      `SELECT leader_id, person_id, held_at FROM (
         SELECT l.id AS leader_id, r.id AS person_id, c.held_at
         FROM conversations c
         CROSS JOIN LATERAL unnest(c.participant_ids) AS l(id)
         CROSS JOIN LATERAL unnest(c.participant_ids) AS r(id)
         WHERE l.id = ANY($1) AND r.id <> l.id AND c.held_at >= $2 AND c.held_at < $3
         UNION ALL
         SELECT n.held_with, n.person_id, (n.held_on + time '12:00') AT TIME ZONE 'UTC'
         FROM conversation_notes n
         WHERE n.held_with = ANY($1)
           AND (n.held_on + time '12:00') AT TIME ZONE 'UTC' >= $2
           AND (n.held_on + time '12:00') AT TIME ZONE 'UTC' < $3
       ) contacts
       ORDER BY held_at`,
      [leaderIds, from, to],
    )
    return rows.map((row) => ({
      leaderId: row.leader_id,
      personId: row.person_id,
      heldAt: row.held_at.toISOString(),
    }))
  }

  async insertNote(input: NoteInput & { id: string; content: string; writtenBy: string }): Promise<NoteRow> {
    const { rows } = await this.pool.query<NoteRowDb>(
      `INSERT INTO conversation_notes (id, person_id, held_with, held_on, kind, content, written_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING ${noteColumns}`,
      [input.id, input.personId, input.heldWith, input.heldOn, input.kind, input.content, input.writtenBy],
    )
    return noteFromRow(rows[0] as NoteRowDb)
  }

  async updateNote(id: string, input: Omit<NoteInput, 'personId'> & { content: string }): Promise<NoteRow> {
    const { rows } = await this.pool.query<NoteRowDb>(
      `UPDATE conversation_notes SET held_with = $2, held_on = $3, kind = $4, content = $5, updated_at = now()
       WHERE id = $1 RETURNING ${noteColumns}`,
      [id, input.heldWith, input.heldOn, input.kind, input.content],
    )
    return noteFromRow(rows[0] as NoteRowDb)
  }

  async deleteNote(id: string): Promise<void> {
    await this.pool.query('DELETE FROM conversation_notes WHERE id = $1', [id])
  }

  async getNote(id: string): Promise<NoteRow | undefined> {
    const { rows } = await this.pool.query<NoteRowDb>(
      `SELECT ${noteColumns} FROM conversation_notes WHERE id = $1`,
      [id],
    )
    return rows[0] ? noteFromRow(rows[0]) : undefined
  }

  async notesOf(personId: string, from?: string): Promise<NoteRow[]> {
    const { rows } = await this.pool.query<NoteRowDb>(
      `SELECT ${noteColumns} FROM conversation_notes
       WHERE person_id = $1 AND ($2::date IS NULL OR held_on >= $2::date)
       ORDER BY held_on DESC, written_at DESC`,
      [personId, from ?? null],
    )
    return rows.map(noteFromRow)
  }

  async firstReceivedAt(): Promise<string | null> {
    const { rows } = await this.pool.query<{ first: Date | null }>(
      `SELECT min(${SEEN_AT}) AS first FROM conversations c`,
    )
    return rows[0]?.first?.toISOString() ?? null
  }

  async alerts(): Promise<(AlertRow & { conversation: ConversationRow })[]> {
    const { rows } = await this.pool.query<
      ConversationRowDb & {
        alert_id: string
        alert_kind: 'conduct'
        at_second: number
        raised_at: Date
        seen_by: string | null
        seen_at: Date | null
        case_id: string | null
        detail: string | null
      }
    >(
      `SELECT c.*, a.id AS alert_id, a.kind AS alert_kind, a.at_second, a.raised_at, a.seen_by, a.seen_at,
         a.case_id, a.detail
       FROM conversation_alerts a JOIN conversations c ON c.id = a.conversation_id
       ORDER BY a.seen_at IS NOT NULL, a.raised_at DESC LIMIT 200`,
    )
    return rows.map((row) => ({
      id: row.alert_id,
      conversationId: row.id,
      kind: row.alert_kind,
      atSecond: row.at_second,
      raisedAt: row.raised_at.toISOString(),
      seenBy: row.seen_by,
      seenAt: row.seen_at?.toISOString() ?? null,
      caseId: row.case_id,
      detail: row.detail,
      conversation: conversationFromRow(row),
    }))
  }

  async alertsOf(conversationId: string): Promise<{ id: string; atSecond: number }[]> {
    const { rows } = await this.pool.query<{ id: string; at_second: number }>(
      'SELECT id, at_second FROM conversation_alerts WHERE conversation_id = $1 ORDER BY at_second',
      [conversationId],
    )
    return rows.map((row) => ({ id: row.id, atSecond: row.at_second }))
  }

  async replaceAlerts(
    conversationId: string,
    alerts: readonly NewAlert[],
    conductJudgeVersion: number,
  ): Promise<void> {
    const client = await this.pool.connect()
    try {
      await client.query('BEGIN')
      const { rows } = await client.query<{
        id: string
        raised_at: Date
        seen_by: string | null
        seen_at: Date | null
        notified_at: Date | null
      }>(
        `DELETE FROM conversation_alerts WHERE conversation_id = $1
         RETURNING id, raised_at, seen_by, seen_at, notified_at`,
        [conversationId],
      )
      const before = new Map(rows.map((row) => [row.id, row]))
      for (const alert of alerts) {
        const carried = alert.carry ? before.get(alert.carry) : undefined
        await client.query(
          `INSERT INTO conversation_alerts
             (id, conversation_id, kind, at_second, case_id, detail, raised_at, seen_by, seen_at, notified_at)
           VALUES ($1, $2, 'conduct', $3, $4, $5, COALESCE($6::timestamptz, now()), $7, $8, $9)
           ON CONFLICT (conversation_id, kind, at_second) DO NOTHING`,
          [
            alert.id,
            conversationId,
            alert.atSecond,
            alert.caseId,
            alert.detail,
            carried?.raised_at ?? null,
            carried?.seen_by ?? null,
            carried?.seen_at ?? null,
            carried?.notified_at ?? null,
          ],
        )
      }
      await client.query('UPDATE conversations SET conduct_judge_version = $2 WHERE id = $1', [
        conversationId,
        conductJudgeVersion,
      ])
      await client.query('COMMIT')
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }
  }

  async alertsToNotify(): Promise<{ id: string; heldAt: string }[]> {
    const { rows } = await this.pool.query<{ id: string; held_at: Date }>(
      `SELECT a.id, c.held_at FROM conversation_alerts a JOIN conversations c ON c.id = a.conversation_id
       WHERE a.notified_at IS NULL AND a.seen_at IS NULL ORDER BY a.raised_at LIMIT 50`,
    )
    return rows.map((row) => ({ id: row.id, heldAt: row.held_at.toISOString() }))
  }

  async markAlertsNotified(ids: readonly string[]): Promise<void> {
    if (ids.length === 0) return
    await this.pool.query('UPDATE conversation_alerts SET notified_at = now() WHERE id = ANY($1)', [ids])
  }

  async noticesOf(pairs: readonly NoticePair[]): Promise<Notice[]> {
    if (pairs.length === 0) return []
    const { rows } = await this.pool.query<{
      recipient_id: string
      leader_id: string
      person_id: string
      since: Date
    }>(
      `SELECT n.recipient_id, n.leader_id, n.person_id, n.since FROM conversation_notices n
       JOIN unnest($1::uuid[], $2::uuid[], $3::timestamptz[]) AS p(leader_id, person_id, since)
         ON p.leader_id = n.leader_id AND p.person_id = n.person_id AND p.since = n.since`,
      [
        pairs.map((pair) => pair.leaderId),
        pairs.map((pair) => pair.personId),
        pairs.map((pair) => pair.since),
      ],
    )
    return rows.map((row) => ({
      recipientId: row.recipient_id,
      leaderId: row.leader_id,
      personId: row.person_id,
      since: row.since.toISOString(),
    }))
  }

  async recordNotices(notices: readonly (Notice & { reached: boolean })[]): Promise<void> {
    if (notices.length === 0) return
    await this.pool.query(
      `INSERT INTO conversation_notices (recipient_id, leader_id, person_id, since, reached)
       SELECT * FROM unnest($1::uuid[], $2::uuid[], $3::uuid[], $4::timestamptz[], $5::boolean[])
       ON CONFLICT DO NOTHING`,
      [
        notices.map((notice) => notice.recipientId),
        notices.map((notice) => notice.leaderId),
        notices.map((notice) => notice.personId),
        notices.map((notice) => notice.since),
        notices.map((notice) => notice.reached),
      ],
    )
  }

  async markAlertSeen(id: string, seenBy: string): Promise<boolean> {
    const result = await this.pool.query(
      'UPDATE conversation_alerts SET seen_by = $2, seen_at = now() WHERE id = $1 AND seen_at IS NULL',
      [id, seenBy],
    )
    return (result.rowCount ?? 0) > 0
  }
}
