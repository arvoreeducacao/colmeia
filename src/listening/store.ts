import type { Pool } from '../db/pool.js'
import { type EnvelopeRow, insertEnvelopes } from './e2e-store.js'
import type { ReportChannel, ReportStatus } from './model.js'

export type ReportRow = {
  id: string
  protocol: string
  accessHash: string
  channel: ReportChannel
  identified: boolean
  reporter: string | null
  reporterPublicKey: string | null
  content: string
  excluded: string[]
  status: ReportStatus
  receivedOn: string
  closedAt: string | null
}

export type MessageRow = {
  id: string
  reportId: string
  author: 'reporter' | 'recipient'
  authorId: string | null
  content: string
  createdAt: string
}

export type RecipientChangeRow = {
  id: string
  personId: string
  change: 'added' | 'removed'
  changedBy: string
  approvedBy: string[]
  changedAt: string
}

type ReportRecord = {
  id: string
  protocol: string
  access_hash: string
  channel: ReportChannel
  identified: boolean
  reporter: string | null
  reporter_public_key: string | null
  content: string
  excluded: string[]
  status: ReportStatus
  received_on: string
  closed_at: Date | null
}

type MessageRecord = {
  id: string
  report_id: string
  author: 'reporter' | 'recipient'
  author_id: string | null
  content: string
  created_at: Date
}

const REPORT_COLUMNS = `id, protocol, access_hash, channel, identified, reporter, reporter_public_key, content, excluded, status,
  to_char(received_on, 'YYYY-MM-DD') AS received_on, closed_at`

const reportFromRecord = (row: ReportRecord): ReportRow => ({
  id: row.id,
  protocol: row.protocol,
  accessHash: row.access_hash,
  channel: row.channel,
  identified: row.identified,
  reporter: row.reporter,
  reporterPublicKey: row.reporter_public_key,
  content: row.content,
  excluded: row.excluded,
  status: row.status,
  receivedOn: row.received_on,
  closedAt: row.closed_at ? row.closed_at.toISOString() : null,
})

const messageFromRecord = (row: MessageRecord): MessageRow => ({
  id: row.id,
  reportId: row.report_id,
  author: row.author,
  authorId: row.author_id,
  content: row.content,
  createdAt: row.created_at.toISOString(),
})

export type ReportLedgerRow = {
  id: string
  channel: ReportChannel
  status: ReportStatus
  receivedOn: string
  messages: number
  replies: number
}

export class ListeningStore {
  constructor(private readonly pool: Pool) {}

  async createReport(
    report: Omit<ReportRow, 'status' | 'closedAt'>,
    envelopes: readonly EnvelopeRow[] = [],
  ): Promise<ReportRow | undefined> {
    const client = await this.pool.connect()
    try {
      await client.query('BEGIN')
      const { rows } = await client.query<ReportRecord>(
        `INSERT INTO listening_reports
           (id, protocol, access_hash, channel, identified, reporter, reporter_public_key, content, excluded, received_on)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         ON CONFLICT (protocol) DO NOTHING RETURNING ${REPORT_COLUMNS}`,
        [
          report.id,
          report.protocol,
          report.accessHash,
          report.channel,
          report.identified,
          report.reporter,
          report.reporterPublicKey,
          report.content,
          report.excluded,
          report.receivedOn,
        ],
      )
      if (rows[0]) await insertEnvelopes(client, envelopes)
      await client.query('COMMIT')
      return rows[0] ? reportFromRecord(rows[0]) : undefined
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }
  }

  async setReporterPublicKey(id: string, publicKey: string): Promise<boolean> {
    const result = await this.pool.query(
      'UPDATE listening_reports SET reporter_public_key = $2 WHERE id = $1 AND reporter_public_key IS NULL',
      [id, publicKey],
    )
    return (result.rowCount ?? 0) > 0
  }

  async report(id: string): Promise<ReportRow | undefined> {
    const { rows } = await this.pool.query<ReportRecord>(
      `SELECT ${REPORT_COLUMNS} FROM listening_reports WHERE id = $1`,
      [id],
    )
    return rows[0] ? reportFromRecord(rows[0]) : undefined
  }

  async byProtocol(protocol: string): Promise<ReportRow | undefined> {
    const { rows } = await this.pool.query<ReportRecord>(
      `SELECT ${REPORT_COLUMNS} FROM listening_reports WHERE protocol = $1`,
      [protocol.toUpperCase()],
    )
    return rows[0] ? reportFromRecord(rows[0]) : undefined
  }

  async reports(): Promise<ReportRow[]> {
    const { rows } = await this.pool.query<ReportRecord>(
      `SELECT ${REPORT_COLUMNS} FROM listening_reports ORDER BY received_on DESC, protocol`,
    )
    return rows.map(reportFromRecord)
  }

  async involved(reportId: string): Promise<string[]> {
    const { rows } = await this.pool.query<{ person_id: string }>(
      'SELECT person_id FROM listening_report_people WHERE report_id = $1 ORDER BY added_at, person_id',
      [reportId],
    )
    return rows.map((row) => row.person_id)
  }

  async addInvolved(reportId: string, personId: string, addedBy: string): Promise<void> {
    await this.pool.query(
      `INSERT INTO listening_report_people (report_id, person_id, added_by) VALUES ($1, $2, $3)
       ON CONFLICT (report_id, person_id) DO NOTHING`,
      [reportId, personId, addedBy],
    )
  }

  async removeInvolved(reportId: string, personId: string): Promise<boolean> {
    const result = await this.pool.query(
      'DELETE FROM listening_report_people WHERE report_id = $1 AND person_id = $2',
      [reportId, personId],
    )
    return (result.rowCount ?? 0) > 0
  }

  async setStatus(id: string, status: ReportStatus, from: readonly ReportStatus[]): Promise<boolean> {
    const result = await this.pool.query(
      `UPDATE listening_reports SET status = $2,
         closed_at = CASE WHEN $2 = 'closed' THEN now() ELSE NULL END
       WHERE id = $1 AND status = ANY($3)`,
      [id, status, from],
    )
    return (result.rowCount ?? 0) > 0
  }

  async addMessage(
    message: Omit<MessageRow, 'createdAt'>,
    envelopes: readonly EnvelopeRow[] = [],
  ): Promise<MessageRow> {
    const client = await this.pool.connect()
    try {
      await client.query('BEGIN')
      const { rows } = await client.query<MessageRecord>(
        `INSERT INTO listening_messages (id, report_id, author, author_id, content)
         VALUES ($1, $2, $3, $4, $5) RETURNING *`,
        [message.id, message.reportId, message.author, message.authorId, message.content],
      )
      await insertEnvelopes(client, envelopes)
      await client.query('COMMIT')
      return messageFromRecord(rows[0] as MessageRecord)
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }
  }

  async message(id: string): Promise<MessageRow | undefined> {
    const { rows } = await this.pool.query<MessageRecord>('SELECT * FROM listening_messages WHERE id = $1', [
      id,
    ])
    return rows[0] ? messageFromRecord(rows[0]) : undefined
  }

  async messages(reportId: string): Promise<MessageRow[]> {
    const { rows } = await this.pool.query<MessageRecord>(
      'SELECT * FROM listening_messages WHERE report_id = $1 ORDER BY created_at, id',
      [reportId],
    )
    return rows.map(messageFromRecord)
  }

  async messageSummaries(): Promise<
    Map<string, { count: number; lastAt: string; lastAuthor: 'reporter' | 'recipient' }>
  > {
    const { rows } = await this.pool.query<{
      report_id: string
      count: string
      last_at: Date
      last_author: 'reporter' | 'recipient'
    }>(
      `SELECT DISTINCT ON (report_id) report_id, count(*) OVER (PARTITION BY report_id) AS count,
         created_at AS last_at, author AS last_author
       FROM listening_messages ORDER BY report_id, created_at DESC, id DESC`,
    )
    return new Map(
      rows.map((row) => [
        row.report_id,
        { count: Number(row.count), lastAt: row.last_at.toISOString(), lastAuthor: row.last_author },
      ]),
    )
  }

  async createIntake(id: string, content: string, createdAt: Date): Promise<void> {
    await this.pool.query('INSERT INTO listening_intakes (id, content, created_at) VALUES ($1, $2, $3)', [
      id,
      content,
      createdAt,
    ])
  }

  async intake(id: string): Promise<{ id: string; content: string; createdAt: string } | undefined> {
    const { rows } = await this.pool.query<{ id: string; content: string; created_at: Date }>(
      'SELECT * FROM listening_intakes WHERE id = $1',
      [id],
    )
    const row = rows[0]
    return row ? { id: row.id, content: row.content, createdAt: row.created_at.toISOString() } : undefined
  }

  async updateIntake(id: string, content: string): Promise<boolean> {
    const result = await this.pool.query('UPDATE listening_intakes SET content = $2 WHERE id = $1', [
      id,
      content,
    ])
    return (result.rowCount ?? 0) > 0
  }

  async deleteIntake(id: string): Promise<boolean> {
    const result = await this.pool.query('DELETE FROM listening_intakes WHERE id = $1', [id])
    return (result.rowCount ?? 0) > 0
  }

  async deleteIntakesBefore(before: Date): Promise<string[]> {
    const { rows } = await this.pool.query<{ id: string }>(
      'DELETE FROM listening_intakes WHERE created_at < $1 RETURNING id',
      [before],
    )
    return rows.map((row) => row.id)
  }

  async recordRecipientChange(change: Omit<RecipientChangeRow, 'changedAt'>): Promise<void> {
    await this.pool.query(
      `INSERT INTO listening_recipient_changes (id, person_id, change, changed_by, approved_by)
       VALUES ($1, $2, $3, $4, $5)`,
      [change.id, change.personId, change.change, change.changedBy, change.approvedBy],
    )
  }

  async recipientChanges(): Promise<RecipientChangeRow[]> {
    const { rows } = await this.pool.query<{
      id: string
      person_id: string
      change: 'added' | 'removed'
      changed_by: string
      approved_by: string[]
      changed_at: Date
    }>('SELECT * FROM listening_recipient_changes ORDER BY changed_at DESC, id LIMIT 200')
    return rows.map((row) => ({
      id: row.id,
      personId: row.person_id,
      change: row.change,
      changedBy: row.changed_by,
      approvedBy: row.approved_by,
      changedAt: row.changed_at.toISOString(),
    }))
  }

  async legacyReports(limit: number): Promise<ReportRow[]> {
    const { rows } = await this.pool.query<ReportRecord>(
      `SELECT ${REPORT_COLUMNS} FROM listening_reports
       WHERE content NOT LIKE 'e2e1.%' OR (reporter IS NOT NULL AND reporter NOT LIKE 'e2e1.%')
       ORDER BY received_on, id LIMIT $1`,
      [limit],
    )
    return rows.map(reportFromRecord)
  }

  async legacyMessages(limit: number): Promise<MessageRow[]> {
    const { rows } = await this.pool.query<MessageRecord>(
      "SELECT * FROM listening_messages WHERE content NOT LIKE 'e2e1.%' ORDER BY created_at, id LIMIT $1",
      [limit],
    )
    return rows.map(messageFromRecord)
  }

  async convertReport(
    id: string,
    from: { content: string; reporter: string | null },
    to: { content: string; reporter: string | null },
    envelopes: readonly EnvelopeRow[],
  ): Promise<boolean> {
    const client = await this.pool.connect()
    try {
      await client.query('BEGIN')
      const result = await client.query(
        `UPDATE listening_reports SET content = $4, reporter = $5
         WHERE id = $1 AND content = $2 AND reporter IS NOT DISTINCT FROM $3`,
        [id, from.content, from.reporter, to.content, to.reporter],
      )
      if ((result.rowCount ?? 0) === 0) {
        await client.query('ROLLBACK')
        return false
      }
      await insertEnvelopes(client, envelopes)
      await client.query('COMMIT')
      return true
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }
  }

  async convertMessage(
    id: string,
    from: string,
    to: string,
    envelopes: readonly EnvelopeRow[],
  ): Promise<boolean> {
    const client = await this.pool.connect()
    try {
      await client.query('BEGIN')
      const result = await client.query(
        'UPDATE listening_messages SET content = $3 WHERE id = $1 AND content = $2',
        [id, from, to],
      )
      if ((result.rowCount ?? 0) === 0) {
        await client.query('ROLLBACK')
        return false
      }
      await insertEnvelopes(client, envelopes)
      await client.query('COMMIT')
      return true
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }
  }

  async ledger(): Promise<ReportLedgerRow[]> {
    const { rows } = await this.pool.query<{
      id: string
      channel: ReportChannel
      status: ReportStatus
      received_on: string
      messages: string
      replies: string
    }>(
      `SELECT r.id, r.channel, r.status, to_char(r.received_on, 'YYYY-MM-DD') AS received_on,
         (SELECT count(*) FROM listening_messages m WHERE m.report_id = r.id) AS messages,
         (SELECT count(*) FROM listening_messages m WHERE m.report_id = r.id AND m.author = 'recipient') AS replies
       FROM listening_reports r ORDER BY r.received_on, r.id`,
    )
    return rows.map((row) => ({
      id: row.id,
      channel: row.channel,
      status: row.status,
      receivedOn: row.received_on,
      messages: Number(row.messages),
      replies: Number(row.replies),
    }))
  }
}
