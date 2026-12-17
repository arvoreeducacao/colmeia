import { randomUUID } from 'node:crypto'
import type { Pool } from '../../db/pool.js'
import type { Reader } from '../../security/audit.js'
import type { FieldVault, SealedRef } from '../../security/vault.js'
import type { FoundVia, NewProspect, Prospect, ProspectChannel, ProspectStatus } from './types.js'

type ProspectField = 'email' | 'outreach' | 'reply'

const field = (prospectId: string, name: ProspectField): SealedRef => ({
  subject: { kind: 'prospect', id: prospectId },
  field: name,
  tier: 'personal',
})

export const normalEmail = (email: string) => email.trim().toLowerCase()

type ProspectRow = {
  id: string
  opening_id: string
  name: string
  city: string | null
  headline: string | null
  profile_url: string | null
  found_via: FoundVia
  found_where: string
  why: string
  email: string | null
  status: ProspectStatus
  outreach: string | null
  thread: string | null
  reply: string | null
  last_inbound_id: string | null
  added_by: string | null
  approved_by: string | null
  application_id: string | null
  contacted_at: Date | null
  reminded_at: Date | null
  replied_at: Date | null
  channel: ProspectChannel | null
  sender_id: string | null
  messaged_at: Date | null
  created_at: Date
  updated_at: Date
}

const iso = (value: Date | null) => (value ? value.toISOString() : null)

const fromRow = (row: ProspectRow): Prospect => ({
  id: row.id,
  openingId: row.opening_id,
  name: row.name,
  city: row.city,
  headline: row.headline,
  profileUrl: row.profile_url,
  foundVia: row.found_via,
  foundWhere: row.found_where,
  why: row.why,
  hasEmail: row.email !== null,
  status: row.status,
  thread: row.thread,
  lastInboundId: row.last_inbound_id,
  addedBy: row.added_by,
  approvedBy: row.approved_by,
  applicationId: row.application_id,
  contactedAt: iso(row.contacted_at),
  remindedAt: iso(row.reminded_at),
  repliedAt: iso(row.replied_at),
  channel: row.channel,
  senderId: row.sender_id,
  messagedAt: iso(row.messaged_at),
  createdAt: row.created_at.toISOString(),
  updatedAt: row.updated_at.toISOString(),
})

export type ProspectChanges = Partial<{
  status: ProspectStatus
  thread: string | null
  lastInboundId: string | null
  approvedBy: string | null
  applicationId: string | null
  contactedAt: string | null
  remindedAt: string | null
  repliedAt: string | null
  channel: ProspectChannel | null
  senderId: string | null
  messagedAt: string | null
}>

const columns: Record<keyof ProspectChanges, string> = {
  status: 'status',
  thread: 'thread',
  lastInboundId: 'last_inbound_id',
  approvedBy: 'approved_by',
  applicationId: 'application_id',
  contactedAt: 'contacted_at',
  remindedAt: 'reminded_at',
  repliedAt: 'replied_at',
  channel: 'channel',
  senderId: 'sender_id',
  messagedAt: 'messaged_at',
}

export class ProspectStore {
  constructor(
    private readonly pool: Pool,
    private readonly vault: FieldVault,
  ) {}

  emailIndex(email: string): string {
    return this.vault.index('email', normalEmail(email))
  }

  async create(input: NewProspect): Promise<Prospect | undefined> {
    const id = randomUUID()
    const email = input.email ? normalEmail(input.email) : null
    const { rows } = await this.pool.query<ProspectRow>(
      `INSERT INTO recruiting_prospects
         (id, opening_id, name, city, headline, profile_url, found_via, found_where, why, email, email_index,
          status, outreach, added_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'found', $12, $13)
       ON CONFLICT (opening_id, email_index) DO NOTHING RETURNING *`,
      [
        id,
        input.openingId,
        input.name,
        input.city,
        input.headline,
        input.profileUrl,
        input.foundVia,
        input.foundWhere,
        input.why,
        email ? await this.vault.seal(field(id, 'email'), email) : null,
        email ? this.emailIndex(email) : null,
        input.outreach ? await this.vault.seal(field(id, 'outreach'), input.outreach) : null,
        input.addedBy,
      ],
    )
    return rows[0] ? fromRow(rows[0]) : undefined
  }

  async get(id: string): Promise<Prospect | undefined> {
    const { rows } = await this.pool.query<ProspectRow>('SELECT * FROM recruiting_prospects WHERE id = $1', [
      id,
    ])
    return rows[0] ? fromRow(rows[0]) : undefined
  }

  async list(filter: { openingId?: string; statuses?: ProspectStatus[] } = {}): Promise<Prospect[]> {
    const { rows } = await this.pool.query<ProspectRow>(
      `SELECT * FROM recruiting_prospects
       WHERE ($1::uuid IS NULL OR opening_id = $1) AND ($2::text[] IS NULL OR status = ANY($2::text[]))
       ORDER BY created_at, id`,
      [filter.openingId ?? null, filter.statuses ?? null],
    )
    return rows.map(fromRow)
  }

  async known(openingId: string, profileUrls: string[], emailIndexes: string[]): Promise<Set<string>> {
    const { rows } = await this.pool.query<{ profile_url: string | null; email_index: string | null }>(
      `SELECT profile_url, email_index FROM recruiting_prospects
       WHERE opening_id = $1 AND (profile_url = ANY($2::text[]) OR email_index = ANY($3::text[]))`,
      [openingId, profileUrls, emailIndexes],
    )
    return new Set(rows.flatMap((row) => [row.profile_url, row.email_index].filter((v): v is string => !!v)))
  }

  async isCandidate(emailIndex: string): Promise<boolean> {
    const { rows } = await this.pool.query('SELECT 1 FROM recruiting_candidates WHERE email_index = $1', [
      emailIndex,
    ])
    return rows.length > 0
  }

  async readEmail(reader: Reader, prospect: Prospect): Promise<string | null> {
    return this.readField(reader, prospect.id, 'email')
  }

  async readOutreach(reader: Reader, prospectIds: string[]): Promise<Map<string, string>> {
    if (prospectIds.length === 0) return new Map()
    const { rows } = await this.pool.query<{ id: string; outreach: string | null }>(
      'SELECT id, outreach FROM recruiting_prospects WHERE id = ANY($1::uuid[])',
      [prospectIds],
    )
    const values = await this.vault.read(
      reader,
      rows.map((row) => ({ ...field(row.id, 'outreach'), sealed: row.outreach })),
    )
    return new Map(rows.flatMap((row, index) => (values[index] ? [[row.id, values[index] as string]] : [])))
  }

  async readReply(reader: Reader, prospectId: string): Promise<string | null> {
    return this.readField(reader, prospectId, 'reply')
  }

  private async readField(reader: Reader, prospectId: string, name: ProspectField): Promise<string | null> {
    const { rows } = await this.pool.query<Record<ProspectField, string | null>>(
      `SELECT ${name} FROM recruiting_prospects WHERE id = $1`,
      [prospectId],
    )
    const sealed = rows[0]?.[name] ?? null
    return this.vault.readOne(reader, { ...field(prospectId, name), sealed })
  }

  async setOutreach(prospectId: string, outreach: string): Promise<void> {
    await this.pool.query('UPDATE recruiting_prospects SET outreach = $2, updated_at = now() WHERE id = $1', [
      prospectId,
      await this.vault.seal(field(prospectId, 'outreach'), outreach),
    ])
  }

  async setReply(prospectId: string, reply: string): Promise<void> {
    await this.pool.query('UPDATE recruiting_prospects SET reply = $2, updated_at = now() WHERE id = $1', [
      prospectId,
      await this.vault.seal(field(prospectId, 'reply'), reply),
    ])
  }

  async update(id: string, changes: ProspectChanges): Promise<Prospect> {
    const entries = Object.entries(changes).filter(([, value]) => value !== undefined)
    const sql = entries.map(([key], index) => `${columns[key as keyof ProspectChanges]} = $${index + 2}`)
    const { rows } = await this.pool.query<ProspectRow>(
      `UPDATE recruiting_prospects SET ${[...sql, 'updated_at = now()'].join(', ')} WHERE id = $1 RETURNING *`,
      [id, ...entries.map(([, value]) => value)],
    )
    if (!rows[0]) throw new Error(`prospect ${id} is missing`)
    return fromRow(rows[0])
  }

  async touch(id: string): Promise<void> {
    await this.pool.query('UPDATE recruiting_prospects SET updated_at = now() WHERE id = $1', [id])
  }

  async forget(id: string): Promise<void> {
    await this.pool.query(
      `UPDATE recruiting_prospects SET email = NULL, outreach = NULL, reply = NULL, city = NULL, headline = NULL,
         why = '', updated_at = now() WHERE id = $1`,
      [id],
    )
  }

  async remove(ids: string[]): Promise<number> {
    if (ids.length === 0) return 0
    const { rowCount } = await this.pool.query(
      'DELETE FROM recruiting_prospects WHERE id = ANY($1::uuid[])',
      [ids],
    )
    return rowCount ?? 0
  }

  async block(emailIndex: string): Promise<void> {
    await this.pool.query(
      'INSERT INTO recruiting_contact_blocks (email_index) VALUES ($1) ON CONFLICT (email_index) DO NOTHING',
      [emailIndex],
    )
  }

  async blockedAmong(emailIndexes: string[]): Promise<Set<string>> {
    if (emailIndexes.length === 0) return new Set()
    const { rows } = await this.pool.query<{ email_index: string }>(
      'SELECT email_index FROM recruiting_contact_blocks WHERE email_index = ANY($1::text[])',
      [emailIndexes],
    )
    return new Set(rows.map((row) => row.email_index))
  }

  async isBlocked(prospectId: string): Promise<boolean> {
    const { rows } = await this.pool.query(
      `SELECT 1 FROM recruiting_prospects p JOIN recruiting_contact_blocks b ON b.email_index = p.email_index
       WHERE p.id = $1`,
      [prospectId],
    )
    return rows.length > 0
  }

  async emailIndexOf(prospectId: string): Promise<string | null> {
    const { rows } = await this.pool.query<{ email_index: string | null }>(
      'SELECT email_index FROM recruiting_prospects WHERE id = $1',
      [prospectId],
    )
    return rows[0]?.email_index ?? null
  }

  async claim(openingId: string, email: string, applicationId: string): Promise<Prospect | undefined> {
    const { rows } = await this.pool.query<ProspectRow>(
      `UPDATE recruiting_prospects SET status = 'applied', application_id = $3, updated_at = now()
       WHERE opening_id = $1 AND email_index = $2 AND status IN ('approved', 'contacted', 'interested', 'no_reply')
       RETURNING *`,
      [openingId, this.emailIndex(email), applicationId],
    )
    if (!rows[0]) return undefined
    await this.pool.query(`UPDATE recruiting_applications SET source = 'sourcing' WHERE id = $1`, [
      applicationId,
    ])
    return fromRow(rows[0])
  }

  async claimById(prospectId: string, applicationId: string): Promise<Prospect | undefined> {
    const { rows } = await this.pool.query<ProspectRow>(
      `UPDATE recruiting_prospects SET status = 'applied', application_id = $2, updated_at = now()
       WHERE id = $1 AND status IN ('approved', 'contacted', 'interested', 'no_reply')
       RETURNING *`,
      [prospectId, applicationId],
    )
    if (!rows[0]) return undefined
    await this.pool.query(`UPDATE recruiting_applications SET source = 'sourcing' WHERE id = $1`, [
      applicationId,
    ])
    return fromRow(rows[0])
  }

  async contactedSince(openingId: string, since: Date): Promise<number> {
    const { rows } = await this.pool.query<{ count: string }>(
      'SELECT count(*) FROM recruiting_prospects WHERE opening_id = $1 AND contacted_at >= $2',
      [openingId, since],
    )
    return Number(rows[0]?.count ?? 0)
  }

  async counts(openingIds: string[]): Promise<Map<string, Record<ProspectStatus, number>>> {
    const result = new Map<string, Record<ProspectStatus, number>>()
    if (openingIds.length === 0) return result
    const { rows } = await this.pool.query<{ opening_id: string; status: ProspectStatus; count: string }>(
      `SELECT opening_id, status, count(*) FROM recruiting_prospects
       WHERE opening_id = ANY($1::uuid[]) GROUP BY opening_id, status`,
      [openingIds],
    )
    for (const row of rows) {
      const counts = result.get(row.opening_id) ?? emptyCounts()
      counts[row.status] = Number(row.count)
      result.set(row.opening_id, counts)
    }
    return result
  }

  async stale(before: Date): Promise<string[]> {
    const { rows } = await this.pool.query<{ id: string }>(
      `SELECT p.id FROM recruiting_prospects p JOIN recruiting_openings o ON o.id = p.opening_id
       WHERE p.status IN ('found', 'approved', 'discarded', 'declined', 'no_reply', 'contacted', 'interested')
         AND (p.created_at < $1 OR o.status = 'closed')`,
      [before],
    )
    return rows.map((row) => row.id)
  }
}

export const emptyCounts = (): Record<ProspectStatus, number> => ({
  found: 0,
  approved: 0,
  contacted: 0,
  interested: 0,
  applied: 0,
  declined: 0,
  opted_out: 0,
  discarded: 0,
  no_reply: 0,
})
