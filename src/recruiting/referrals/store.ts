import { createHash, randomBytes, randomUUID } from 'node:crypto'
import type { Pool } from '../../db/pool.js'
import type { Reader } from '../../security/audit.js'
import type { FieldVault, SealedRef } from '../../security/vault.js'
import type { ApplicationStatus } from '../types.js'

export type Referral = {
  id: string
  openingId: string
  referrerId: string
  candidateId: string
  applicationId: string | null
  invitedAt: string
  linkSentAt: string | null
  toldState: string | null
}

export type ReferralRow = Referral & {
  openingTitle: string
  openingSlug: string | null
  openingStatus: string
  teamName: string | null
  candidateName: string
  stage: string | null
  status: ApplicationStatus | null
  rejectedStage: string | null
  rejectedAt: string | null
  feedbackStatus: 'pending' | 'sent' | null
  appliedAt: string | null
  changedAt: string | null
}

export type ReferralFunnelRow = {
  openingId: string
  stage: string | null
  status: ApplicationStatus | null
}

type Row = {
  id: string
  opening_id: string
  referrer_id: string
  candidate_id: string
  application_id: string | null
  invited_at: Date
  link_sent_at: Date | null
  told_state: string | null
}

type ListRow = Row & {
  opening_title: string
  opening_slug: string | null
  opening_status: string
  team_name: string | null
  candidate_name: string
  stage: string | null
  status: ApplicationStatus | null
  rejected_stage: string | null
  rejected_at: Date | null
  feedback_status: 'pending' | 'sent' | null
  applied_at: Date | null
  changed_at: Date | null
}

const iso = (value: Date | null) => (value ? value.toISOString() : null)

const fromRow = (row: Row): Referral => ({
  id: row.id,
  openingId: row.opening_id,
  referrerId: row.referrer_id,
  candidateId: row.candidate_id,
  applicationId: row.application_id,
  invitedAt: row.invited_at.toISOString(),
  linkSentAt: iso(row.link_sent_at),
  toldState: row.told_state,
})

const fromListRow = (row: ListRow): ReferralRow => ({
  ...fromRow(row),
  openingTitle: row.opening_title,
  openingSlug: row.opening_slug,
  openingStatus: row.opening_status,
  teamName: row.team_name,
  candidateName: row.candidate_name,
  stage: row.stage,
  status: row.status,
  rejectedStage: row.rejected_stage,
  rejectedAt: iso(row.rejected_at),
  feedbackStatus: row.feedback_status,
  appliedAt: iso(row.applied_at),
  changedAt: iso(row.changed_at),
})

const field = (candidateId: string, name: 'linkedin' | 'referral_note'): SealedRef => ({
  subject: { kind: 'candidate', id: candidateId },
  field: name,
  tier: 'personal',
})

export const tokenHash = (token: string) => createHash('sha256').update(token).digest('base64url')

const listColumns = `r.id, r.opening_id, r.referrer_id, r.candidate_id, r.application_id, r.invited_at,
  r.link_sent_at, r.told_state, o.title AS opening_title, o.slug AS opening_slug,
  o.status AS opening_status, o.team_name, coalesce(a.contact_name, c.name) AS candidate_name, a.stage, a.status,
  a.rejected_stage, a.rejected_at, a.feedback_status, a.created_at AS applied_at, a.updated_at AS changed_at`

const listFrom = `FROM recruiting_referrals r
  JOIN recruiting_openings o ON o.id = r.opening_id
  JOIN recruiting_candidates c ON c.id = r.candidate_id
  LEFT JOIN recruiting_applications a ON a.id = r.application_id`

export class ReferralStore {
  constructor(
    private readonly pool: Pool,
    private readonly vault: FieldVault,
  ) {}

  async create(input: {
    openingId: string
    referrerId: string
    candidateId: string
    linkedinUrl: string | null
    note: string | null
  }): Promise<{ referral: Referral; token: string } | null> {
    const id = randomUUID()
    const token = randomBytes(24).toString('base64url')
    const { rows } = await this.pool.query<Row>(
      `INSERT INTO recruiting_referrals (id, opening_id, referrer_id, candidate_id, linkedin_url, note, token_hash)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (opening_id, candidate_id) DO NOTHING
       RETURNING id, opening_id, referrer_id, candidate_id, application_id, invited_at, link_sent_at, told_state`,
      [
        id,
        input.openingId,
        input.referrerId,
        input.candidateId,
        await this.vault.sealNullable(field(input.candidateId, 'linkedin'), input.linkedinUrl),
        await this.vault.sealNullable(field(input.candidateId, 'referral_note'), input.note),
        tokenHash(token),
      ],
    )
    return rows[0] ? { referral: fromRow(rows[0]), token } : null
  }

  async renewToken(id: string): Promise<string> {
    const token = randomBytes(24).toString('base64url')
    await this.pool.query('UPDATE recruiting_referrals SET token_hash = $2 WHERE id = $1', [
      id,
      tokenHash(token),
    ])
    return token
  }

  async markLinkSent(id: string, at: Date): Promise<void> {
    await this.pool.query('UPDATE recruiting_referrals SET link_sent_at = $2 WHERE id = $1', [id, at])
  }

  async get(id: string): Promise<ReferralRow | null> {
    const { rows } = await this.pool.query<ListRow>(`SELECT ${listColumns} ${listFrom} WHERE r.id = $1`, [id])
    return rows[0] ? fromListRow(rows[0]) : null
  }

  async byToken(token: string): Promise<(Referral & { referrerName: string }) | null> {
    const { rows } = await this.pool.query<Row & { referrer_name: string }>(
      `SELECT r.id, r.opening_id, r.referrer_id, r.candidate_id, r.application_id, r.invited_at, r.link_sent_at,
              r.told_state, p.name AS referrer_name
         FROM recruiting_referrals r JOIN people p ON p.id = r.referrer_id
        WHERE r.token_hash = $1`,
      [tokenHash(token)],
    )
    return rows[0] ? { ...fromRow(rows[0]), referrerName: rows[0].referrer_name } : null
  }

  async ofApplication(applicationId: string): Promise<(Referral & { referrerName: string }) | null> {
    const { rows } = await this.pool.query<Row & { referrer_name: string }>(
      `SELECT r.id, r.opening_id, r.referrer_id, r.candidate_id, r.application_id, r.invited_at, r.link_sent_at,
              r.told_state, p.name AS referrer_name
         FROM recruiting_referrals r JOIN people p ON p.id = r.referrer_id
        WHERE r.application_id = $1`,
      [applicationId],
    )
    return rows[0] ? { ...fromRow(rows[0]), referrerName: rows[0].referrer_name } : null
  }

  async link(id: string, applicationId: string, state: string): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      `UPDATE recruiting_referrals SET application_id = $2, told_state = $3
        WHERE id = $1 AND application_id IS NULL`,
      [id, applicationId, state],
    )
    return (rowCount ?? 0) > 0
  }

  async ofReferrer(referrerId: string): Promise<ReferralRow[]> {
    const { rows } = await this.pool.query<ListRow>(
      `SELECT ${listColumns} ${listFrom} WHERE r.referrer_id = $1 ORDER BY r.invited_at DESC`,
      [referrerId],
    )
    return rows.map(fromListRow)
  }

  async linked(): Promise<ReferralRow[]> {
    const { rows } = await this.pool.query<ListRow>(
      `SELECT ${listColumns} ${listFrom} WHERE r.application_id IS NOT NULL
         AND (r.told_state IS NULL OR r.told_state NOT LIKE 'closed:%')`,
    )
    return rows.map(fromListRow)
  }

  async told(id: string, state: string, at: Date): Promise<void> {
    await this.pool.query('UPDATE recruiting_referrals SET told_state = $2, told_at = $3 WHERE id = $1', [
      id,
      state,
      at,
    ])
  }

  async funnel(): Promise<ReferralFunnelRow[]> {
    const { rows } = await this.pool.query<{
      opening_id: string
      stage: string | null
      status: ApplicationStatus | null
      rejected_stage: string | null
    }>(
      `SELECT r.opening_id, a.stage, a.status, a.rejected_stage
         FROM recruiting_referrals r
         JOIN recruiting_openings o ON o.id = r.opening_id AND o.status = 'open'
         LEFT JOIN recruiting_applications a ON a.id = r.application_id`,
    )
    return rows.map((row) => ({
      openingId: row.opening_id,
      stage: row.status === 'rejected' ? (row.rejected_stage ?? row.stage) : row.stage,
      status: row.status,
    }))
  }

  async readNote(reader: Reader, id: string): Promise<{ note: string | null; linkedinUrl: string | null }> {
    const { rows } = await this.pool.query<{
      candidate_id: string
      note: string | null
      linkedin_url: string | null
    }>('SELECT candidate_id, note, linkedin_url FROM recruiting_referrals WHERE id = $1', [id])
    const row = rows[0]
    if (!row) return { note: null, linkedinUrl: null }
    return {
      note: await this.vault.readOne(reader, {
        ...field(row.candidate_id, 'referral_note'),
        sealed: row.note,
      }),
      linkedinUrl: await this.vault.readOne(reader, {
        ...field(row.candidate_id, 'linkedin'),
        sealed: row.linkedin_url,
      }),
    }
  }
}
