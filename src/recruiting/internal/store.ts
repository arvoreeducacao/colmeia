import { randomUUID } from 'node:crypto'
import type { Pool } from '../../db/pool.js'
import type { Reader } from '../../security/audit.js'
import type { FieldVault, SealedRef } from '../../security/vault.js'
import type { MatchRow, MatchStatus, Reasons } from './types.js'

type MatchDb = {
  id: string
  opening_id: string
  person_id: string
  leader_id: string | null
  status: MatchStatus
  reasons: string
  message: string
  leader_note: string | null
  message_edited: boolean
  note_edited: boolean
  sent_via: 'slack' | 'by_hand' | null
  leader_told: boolean
  decided_by: string | null
  decided_at: Date | null
  proposed_at: Date
}

const fromRow = (row: MatchDb): MatchRow => ({
  id: row.id,
  openingId: row.opening_id,
  personId: row.person_id,
  leaderId: row.leader_id,
  status: row.status,
  reasons: row.reasons,
  message: row.message,
  leaderNote: row.leader_note,
  messageEdited: row.message_edited,
  noteEdited: row.note_edited,
  sentVia: row.sent_via,
  leaderTold: row.leader_told,
  decidedBy: row.decided_by,
  decidedAt: row.decided_at?.toISOString() ?? null,
  proposedAt: row.proposed_at.toISOString(),
})

export type OpenedMatch = Omit<MatchRow, 'reasons' | 'message' | 'leaderNote'> & {
  reasons: Reasons
  message: string
  leaderNote: string | null
}

export type NewMatch = {
  openingId: string
  personId: string
  leaderId: string | null
  reasons: Reasons
  message: string
  leaderNote: string | null
}

export class InternalMatchStore {
  constructor(
    private readonly pool: Pool,
    private readonly vault: FieldVault,
  ) {}

  private ref(row: Pick<MatchRow, 'id' | 'personId'>, field: string): SealedRef {
    return { subject: { kind: 'person', id: row.personId }, field, tier: 'development', scope: row.id }
  }

  async checks(openingId: string): Promise<{ matchedAt: string | null; pooledAt: string | null }> {
    const { rows } = await this.pool.query<{ matched_at: Date | null; pooled_at: Date | null }>(
      'SELECT matched_at, pooled_at FROM recruiting_internal_checks WHERE opening_id = $1',
      [openingId],
    )
    return {
      matchedAt: rows[0]?.matched_at?.toISOString() ?? null,
      pooledAt: rows[0]?.pooled_at?.toISOString() ?? null,
    }
  }

  async markChecked(openingId: string, what: 'matched' | 'pooled', at: Date): Promise<void> {
    const column = what === 'matched' ? 'matched_at' : 'pooled_at'
    await this.pool.query(
      `INSERT INTO recruiting_internal_checks (opening_id, ${column}) VALUES ($1, $2)
       ON CONFLICT (opening_id) DO UPDATE SET ${column} = EXCLUDED.${column}`,
      [openingId, at],
    )
  }

  async create(input: NewMatch): Promise<MatchRow | undefined> {
    const id = randomUUID()
    const keys = { id, personId: input.personId }
    const { rows } = await this.pool.query<MatchDb>(
      `INSERT INTO recruiting_internal_matches (id, opening_id, person_id, leader_id, status, reasons, message, leader_note)
       VALUES ($1, $2, $3, $4, 'proposed', $5, $6, $7)
       ON CONFLICT (opening_id, person_id) DO NOTHING
       RETURNING *`,
      [
        id,
        input.openingId,
        input.personId,
        input.leaderId,
        await this.vault.seal(this.ref(keys, 'internal_match_reasons'), JSON.stringify(input.reasons)),
        await this.vault.seal(this.ref(keys, 'internal_match_message'), input.message),
        input.leaderNote
          ? await this.vault.seal(this.ref(keys, 'internal_match_leader_note'), input.leaderNote)
          : null,
      ],
    )
    return rows[0] ? fromRow(rows[0]) : undefined
  }

  async get(id: string): Promise<MatchRow | undefined> {
    const { rows } = await this.pool.query<MatchDb>(
      'SELECT * FROM recruiting_internal_matches WHERE id = $1',
      [id],
    )
    return rows[0] ? fromRow(rows[0]) : undefined
  }

  async ofOpening(openingId: string): Promise<MatchRow[]> {
    const { rows } = await this.pool.query<MatchDb>(
      'SELECT * FROM recruiting_internal_matches WHERE opening_id = $1 ORDER BY proposed_at, id',
      [openingId],
    )
    return rows.map(fromRow)
  }

  async known(openingId: string): Promise<Set<string>> {
    const { rows } = await this.pool.query<{ person_id: string }>(
      'SELECT person_id FROM recruiting_internal_matches WHERE opening_id = $1',
      [openingId],
    )
    return new Set(rows.map((row) => row.person_id))
  }

  async open(reader: Reader, row: MatchRow): Promise<OpenedMatch> {
    const [reasons, message, leaderNote] = await Promise.all([
      this.vault.readOne(reader, { ...this.ref(row, 'internal_match_reasons'), sealed: row.reasons }),
      this.vault.readOne(reader, { ...this.ref(row, 'internal_match_message'), sealed: row.message }),
      row.leaderNote
        ? this.vault.readOne(reader, {
            ...this.ref(row, 'internal_match_leader_note'),
            sealed: row.leaderNote,
          })
        : Promise.resolve(null),
    ])
    return {
      ...row,
      reasons: reasons ? (JSON.parse(reasons) as Reasons) : { why: '', evidence: [] },
      message: message ?? '',
      leaderNote,
    }
  }

  async edit(row: MatchRow, changes: { message?: string; leaderNote?: string }): Promise<boolean> {
    const message =
      changes.message === undefined
        ? null
        : await this.vault.seal(this.ref(row, 'internal_match_message'), changes.message)
    const note =
      changes.leaderNote === undefined
        ? null
        : await this.vault.seal(this.ref(row, 'internal_match_leader_note'), changes.leaderNote)
    const { rowCount } = await this.pool.query(
      `UPDATE recruiting_internal_matches SET
         message = COALESCE($2, message), message_edited = message_edited OR $2 IS NOT NULL,
         leader_note = COALESCE($3, leader_note), note_edited = note_edited OR $3 IS NOT NULL
       WHERE id = $1 AND status = 'proposed'`,
      [row.id, message, note],
    )
    return (rowCount ?? 0) > 0
  }

  async invite(
    row: MatchRow,
    input: { message: string; leaderNote: string | null; by: string; at: Date },
  ): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      `UPDATE recruiting_internal_matches SET status = 'invited', message = $2, leader_note = $3,
         decided_by = $4, decided_at = $5
       WHERE id = $1 AND status = 'proposed'`,
      [
        row.id,
        await this.vault.seal(this.ref(row, 'internal_match_message'), input.message),
        input.leaderNote
          ? await this.vault.seal(this.ref(row, 'internal_match_leader_note'), input.leaderNote)
          : null,
        input.by,
        input.at,
      ],
    )
    return (rowCount ?? 0) > 0
  }

  async delivered(id: string, sentVia: 'slack' | 'by_hand', leaderTold: boolean): Promise<void> {
    await this.pool.query(
      'UPDATE recruiting_internal_matches SET sent_via = $2, leader_told = $3 WHERE id = $1',
      [id, sentVia, leaderTold],
    )
  }

  async setStatus(
    id: string,
    from: MatchStatus,
    to: MatchStatus,
    by: string | null,
    at: Date | null,
  ): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      `UPDATE recruiting_internal_matches SET status = $3, decided_by = $4, decided_at = $5
       WHERE id = $1 AND status = $2`,
      [id, from, to, by, at],
    )
    return (rowCount ?? 0) > 0
  }

  async dropProposed(openingId: string): Promise<void> {
    await this.pool.query(
      `DELETE FROM recruiting_internal_matches WHERE opening_id = $1 AND status = 'proposed'`,
      [openingId],
    )
  }
}
