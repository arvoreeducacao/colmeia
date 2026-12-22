import { randomUUID } from 'node:crypto'
import type { Pool } from '../db/pool.js'
import type { Reader } from '../security/audit.js'
import type { FieldVault, SealedRef } from '../security/vault.js'

export type ExitAsk = {
  id: string
  requestId: string | null
  personId: string
  askedBy: string
  lastDay: string | null
  hasReason: boolean
  askedAt: string
  cancelledAt: string | null
}

export type AskWords = { reason: string | null; comment: string | null }

export type NewAsk = AskWords & {
  personId: string
  askedBy: string
  lastDay: string | null
  askedAt: Date
}

export type ExitContact = { confirmedBy: string | null; confirmedAt: string }

type AskRow = {
  id: string
  request_id: string | null
  person_id: string
  asked_by: string
  last_day: string | null
  reason: string | null
  comment: string | null
  asked_at: Date
  cancelled_at: Date | null
}

const askFromRow = (row: AskRow): ExitAsk => ({
  id: row.id,
  requestId: row.request_id,
  personId: row.person_id,
  askedBy: row.asked_by,
  lastDay: row.last_day,
  hasReason: row.reason !== null,
  askedAt: row.asked_at.toISOString(),
  cancelledAt: row.cancelled_at?.toISOString() ?? null,
})

export const isOwn = (ask: Pick<ExitAsk, 'personId' | 'askedBy'>) => ask.personId === ask.askedBy

const wordsRef = (field: 'exit_reason' | 'exit_comment', personId: string, askId: string): SealedRef => ({
  subject: { kind: 'person', id: personId },
  field,
  tier: 'personal',
  scope: `ask:${askId}`,
})

const contactRef = (personId: string, requestId: string): SealedRef => ({
  subject: { kind: 'person', id: personId },
  field: 'personal_email',
  tier: 'personal',
  scope: `offboarding:${requestId}`,
})

export class ExitAsks {
  constructor(
    private readonly pool: Pool,
    private readonly vault: FieldVault,
  ) {}

  async ownAsksOpen(): Promise<boolean> {
    const { rows } = await this.pool.query<{ own_asks: boolean }>('SELECT own_asks FROM exit_settings')
    return rows[0]?.own_asks ?? false
  }

  async openOwnAsks(open: boolean, by: string): Promise<void> {
    await this.pool.query(
      `INSERT INTO exit_settings (own_asks, updated_by) VALUES ($1, $2)
       ON CONFLICT (id) DO UPDATE
       SET own_asks = EXCLUDED.own_asks, updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [open, by],
    )
  }

  async leadersReadReason(): Promise<boolean> {
    const { rows } = await this.pool.query<{ leaders_read_reason: boolean }>(
      'SELECT leaders_read_reason FROM exit_settings',
    )
    return rows[0]?.leaders_read_reason ?? false
  }

  async shareReason(shared: boolean, by: string): Promise<void> {
    await this.pool.query(
      `INSERT INTO exit_settings (own_asks, leaders_read_reason, updated_by) VALUES (false, $1, $2)
       ON CONFLICT (id) DO UPDATE
       SET leaders_read_reason = EXCLUDED.leaders_read_reason, updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [shared, by],
    )
  }

  async add(input: NewAsk): Promise<string> {
    const id = randomUUID()
    const { personId, askedBy, lastDay, askedAt } = input
    await this.pool.query(
      `INSERT INTO exit_asks (id, person_id, asked_by, last_day, reason, comment, asked_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        id,
        personId,
        askedBy,
        lastDay,
        await this.vault.sealNullable(wordsRef('exit_reason', personId, id), input.reason),
        await this.vault.sealNullable(wordsRef('exit_comment', personId, id), input.comment),
        askedAt,
      ],
    )
    return id
  }

  async attach(id: string, requestId: string): Promise<void> {
    const client = await this.pool.connect()
    try {
      await client.query('BEGIN')
      await client.query(
        `UPDATE exit_asks latest SET last_day = coalesce(latest.last_day, earlier.last_day)
         FROM exit_asks earlier
         WHERE latest.id = $1 AND earlier.id <> latest.id
           AND earlier.request_id = $2 AND earlier.asked_by = latest.asked_by`,
        [id, requestId],
      )
      await client.query(
        `DELETE FROM exit_asks earlier USING exit_asks latest
         WHERE latest.id = $1 AND earlier.id <> latest.id
           AND earlier.request_id = $2 AND earlier.asked_by = latest.asked_by`,
        [id, requestId],
      )
      await client.query('UPDATE exit_asks SET request_id = $2 WHERE id = $1', [id, requestId])
      await client.query('COMMIT')
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }
  }

  async drop(id: string): Promise<void> {
    await this.pool.query('DELETE FROM exit_asks WHERE id = $1', [id])
  }

  async ofRequest(requestId: string): Promise<ExitAsk[]> {
    const { rows } = await this.pool.query<AskRow>(
      'SELECT * FROM exit_asks WHERE request_id = $1 ORDER BY asked_at, id',
      [requestId],
    )
    return rows.map(askFromRow)
  }

  async expectedDays(): Promise<Record<string, string>> {
    const { rows } = await this.pool.query<{ request_id: string; last_day: string }>(
      `SELECT DISTINCT ON (request_id) request_id, last_day FROM exit_asks
       WHERE request_id IS NOT NULL AND cancelled_at IS NULL AND last_day IS NOT NULL
       ORDER BY request_id, (person_id = asked_by) DESC, asked_at DESC`,
    )
    return Object.fromEntries(rows.map((row) => [row.request_id, row.last_day]))
  }

  async openFor(requestId: string, personId: string): Promise<ExitAsk[]> {
    const { rows } = await this.pool.query<AskRow>(
      `SELECT * FROM exit_asks
       WHERE cancelled_at IS NULL AND (request_id = $1 OR (request_id IS NULL AND person_id = $2))
       ORDER BY asked_at DESC, id`,
      [requestId, personId],
    )
    return rows.map(askFromRow)
  }

  async words(reader: Reader, requestId: string): Promise<Map<string, AskWords>> {
    const { rows } = await this.pool.query<AskRow>('SELECT * FROM exit_asks WHERE request_id = $1', [
      requestId,
    ])
    const opened = await this.vault.read(
      reader,
      rows.flatMap((row) => [
        { ...wordsRef('exit_reason', row.person_id, row.id), sealed: row.reason },
        { ...wordsRef('exit_comment', row.person_id, row.id), sealed: row.comment },
      ]),
    )
    return new Map(
      rows.map((row, index) => [
        row.id,
        { reason: opened[index * 2] ?? null, comment: opened[index * 2 + 1] ?? null },
      ]),
    )
  }

  async waitingOwn(): Promise<{ id: string; requestId: string; askedAt: Date; remindedOn: string | null }[]> {
    const { rows } = await this.pool.query<{
      id: string
      request_id: string
      asked_at: Date
      reminded_on: string | null
    }>(
      `SELECT a.id, a.request_id, a.asked_at, a.reminded_on
       FROM exit_asks a JOIN flow_requests r ON r.id = a.request_id
       WHERE a.asked_by = a.person_id AND a.cancelled_at IS NULL AND r.closed_at IS NULL
       ORDER BY a.asked_at, a.id`,
    )
    return rows.map((row) => ({
      id: row.id,
      requestId: row.request_id,
      askedAt: row.asked_at,
      remindedOn: row.reminded_on,
    }))
  }

  async claimReminder(id: string, day: string): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      `UPDATE exit_asks SET reminded_on = $2
       WHERE id = $1 AND cancelled_at IS NULL AND (reminded_on IS NULL OR reminded_on < $2)`,
      [id, day],
    )
    return rowCount === 1
  }

  async cancel(id: string, at: Date): Promise<void> {
    await this.pool.query('UPDATE exit_asks SET cancelled_at = $2 WHERE id = $1 AND cancelled_at IS NULL', [
      id,
      at,
    ])
  }

  async confirmContact(input: {
    requestId: string
    personId: string
    email: string
    by: string
    at: Date
  }): Promise<void> {
    const { requestId, personId, email, by, at } = input
    await this.pool.query(
      `INSERT INTO exit_contacts (request_id, person_id, email, confirmed_by, confirmed_at)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (request_id) DO UPDATE
       SET email = EXCLUDED.email, confirmed_by = EXCLUDED.confirmed_by, confirmed_at = EXCLUDED.confirmed_at`,
      [requestId, personId, await this.vault.seal(contactRef(personId, requestId), email), by, at],
    )
  }

  async contact(reader: Reader, requestId: string): Promise<(ExitContact & { email: string }) | null> {
    const { rows } = await this.pool.query<{
      person_id: string
      email: string
      confirmed_by: string | null
      confirmed_at: Date
    }>('SELECT person_id, email, confirmed_by, confirmed_at FROM exit_contacts WHERE request_id = $1', [
      requestId,
    ])
    const row = rows[0]
    if (!row) return null
    const email = await this.vault.readOne(reader, {
      ...contactRef(row.person_id, requestId),
      sealed: row.email,
    })
    if (email === null) return null
    return { email, confirmedBy: row.confirmed_by, confirmedAt: row.confirmed_at.toISOString() }
  }
}
