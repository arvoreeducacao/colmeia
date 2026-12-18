import type pg from 'pg'
import type { Pool } from '../db/pool.js'
import type { Envelope, HolderKind, KeyWrap, SealSubject, SubjectKind } from '../e2e/index.js'

export type KeyRow = { id: string; personId: string; publicKey: string; createdAt: string }

export type WrapRow = KeyWrap & { id: string; keyId: string; createdAt: string }

export type ChannelKeyRow = {
  id: string
  publicKey: string
  ciphertext: string
  createdBy: string
  createdAt: string
}

export type RecoveryKeyRow = {
  id: string
  holderId: string
  publicKey: string
  uses: number
  createdAt: string
}

export type RecoveryHolderRow = { personId: string; setBy: string; setAt: string }

export type RecoveryRequestRow = {
  id: string
  personId: string
  keyId: string
  publicKey: string
  wrap: KeyWrap
  device: string | null
  status: 'open' | 'completed' | 'cancelled'
  createdAt: string
}

export type EnvelopeRow = SealSubject & { holderKind: HolderKind; holderId: string; wrapped: string }

export type PendingItem = {
  subject: SealSubject
  viewerWrapped: string
  reportId: string | null
}

export type Target = { kind: HolderKind; id: string }

type Queryable = Pick<pg.Pool | pg.PoolClient, 'query'>

const iso = (value: Date) => value.toISOString()

const keyFrom = (row: { id: string; person_id: string; public_key: string; created_at: Date }): KeyRow => ({
  id: row.id,
  personId: row.person_id,
  publicKey: row.public_key,
  createdAt: iso(row.created_at),
})

const wrapFrom = (row: {
  id: string
  key_id: string
  mode: 'passkey' | 'phrase'
  credential_id: string | null
  prf_salt: string | null
  kdf: KeyWrap['kdf']
  wrapped_key: string
  created_at: Date
}): WrapRow => ({
  id: row.id,
  keyId: row.key_id,
  mode: row.mode,
  credentialId: row.credential_id,
  prfSalt: row.prf_salt,
  kdf: row.kdf,
  wrapped: row.wrapped_key,
  createdAt: iso(row.created_at),
})

const recoveryKeyFrom = (row: {
  id: string
  holder_id: string
  public_key: string
  uses: number
  created_at: Date
}): RecoveryKeyRow => ({
  id: row.id,
  holderId: row.holder_id,
  publicKey: row.public_key,
  uses: row.uses,
  createdAt: iso(row.created_at),
})

const requestFrom = (row: {
  id: string
  person_id: string
  key_id: string
  public_key: string
  wrap: KeyWrap
  device: string | null
  status: 'open' | 'completed' | 'cancelled'
  created_at: Date
}): RecoveryRequestRow => ({
  id: row.id,
  personId: row.person_id,
  keyId: row.key_id,
  publicKey: row.public_key,
  wrap: row.wrap,
  device: row.device,
  status: row.status,
  createdAt: iso(row.created_at),
})

const insertWrap = (db: Queryable, id: string, keyId: string, wrap: KeyWrap) =>
  db.query(
    `INSERT INTO listening_key_wraps (id, key_id, mode, credential_id, prf_salt, kdf, wrapped_key)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [id, keyId, wrap.mode, wrap.credentialId, wrap.prfSalt, JSON.stringify(wrap.kdf), wrap.wrapped],
  )

export const insertEnvelopes = async (db: Queryable, envelopes: readonly EnvelopeRow[]): Promise<number> => {
  let created = 0
  for (const envelope of envelopes) {
    const result = await db.query(
      `INSERT INTO listening_envelopes (subject_kind, subject_id, field, holder_kind, holder_id, wrapped_key)
       VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING`,
      [envelope.kind, envelope.id, envelope.field, envelope.holderKind, envelope.holderId, envelope.wrapped],
    )
    created += result.rowCount ?? 0
  }
  return created
}

export const envelopeRows = (subject: SealSubject, envelopes: readonly Envelope[]): EnvelopeRow[] =>
  envelopes.map((envelope) => ({ ...subject, ...envelope }))

export class E2eStore {
  constructor(private readonly pool: Pool) {}

  async transaction<T>(work: (client: pg.PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect()
    try {
      await client.query('BEGIN')
      const result = await work(client)
      await client.query('COMMIT')
      return result
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }
  }

  async keys(): Promise<KeyRow[]> {
    const { rows } = await this.pool.query('SELECT * FROM listening_recipient_keys ORDER BY created_at, id')
    return rows.map(keyFrom)
  }

  async keyOf(personId: string): Promise<KeyRow | undefined> {
    const { rows } = await this.pool.query('SELECT * FROM listening_recipient_keys WHERE person_id = $1', [
      personId,
    ])
    return rows[0] ? keyFrom(rows[0]) : undefined
  }

  async keyById(id: string): Promise<KeyRow | undefined> {
    const { rows } = await this.pool.query('SELECT * FROM listening_recipient_keys WHERE id = $1', [id])
    return rows[0] ? keyFrom(rows[0]) : undefined
  }

  async wraps(keyId: string): Promise<WrapRow[]> {
    const { rows } = await this.pool.query(
      'SELECT * FROM listening_key_wraps WHERE key_id = $1 ORDER BY created_at, id',
      [keyId],
    )
    return rows.map(wrapFrom)
  }

  async registerKey(key: Omit<KeyRow, 'createdAt'>, wrapId: string, wrap: KeyWrap): Promise<void> {
    await this.transaction(async (client) => {
      await this.dropKeyOf(client, key.personId)
      await client.query(
        'INSERT INTO listening_recipient_keys (id, person_id, public_key) VALUES ($1, $2, $3)',
        [key.id, key.personId, key.publicKey],
      )
      await insertWrap(client, wrapId, key.id, wrap)
    })
  }

  private async dropKeyOf(db: Queryable, personId: string): Promise<void> {
    const { rows } = await db.query<{ id: string }>(
      'DELETE FROM listening_recipient_keys WHERE person_id = $1 RETURNING id',
      [personId],
    )
    for (const row of rows)
      await db.query("DELETE FROM listening_envelopes WHERE holder_kind = 'recipient' AND holder_id = $1", [
        row.id,
      ])
  }

  async deleteKeyOf(personId: string): Promise<boolean> {
    return this.transaction(async (client) => {
      const before = await client.query('SELECT 1 FROM listening_recipient_keys WHERE person_id = $1', [
        personId,
      ])
      await this.dropKeyOf(client, personId)
      return (before.rowCount ?? 0) > 0
    })
  }

  async addWrap(id: string, keyId: string, wrap: KeyWrap): Promise<boolean> {
    const result = await this.pool.query(
      `INSERT INTO listening_key_wraps (id, key_id, mode, credential_id, prf_salt, kdf, wrapped_key)
       VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT DO NOTHING`,
      [id, keyId, wrap.mode, wrap.credentialId, wrap.prfSalt, JSON.stringify(wrap.kdf), wrap.wrapped],
    )
    return (result.rowCount ?? 0) > 0
  }

  async removeWrap(keyId: string, wrapId: string): Promise<'removed' | 'missing' | 'last'> {
    return this.transaction(async (client) => {
      const { rows } = await client.query<{ id: string }>(
        'SELECT id FROM listening_key_wraps WHERE key_id = $1 FOR UPDATE',
        [keyId],
      )
      if (!rows.some((row) => row.id === wrapId)) return 'missing'
      if (rows.length === 1) return 'last'
      await client.query('DELETE FROM listening_key_wraps WHERE id = $1', [wrapId])
      return 'removed'
    })
  }

  async channelKey(): Promise<ChannelKeyRow | undefined> {
    const { rows } = await this.pool.query(
      'SELECT id, public_key, ciphertext, created_by, created_at FROM listening_channel_key',
    )
    const row = rows[0]
    return row
      ? {
          id: row.id,
          publicKey: row.public_key,
          ciphertext: row.ciphertext,
          createdBy: row.created_by,
          createdAt: iso(row.created_at),
        }
      : undefined
  }

  async createChannelKey(
    key: Omit<ChannelKeyRow, 'createdAt'>,
    envelopes: readonly EnvelopeRow[],
  ): Promise<boolean> {
    return this.transaction(async (client) => {
      const result = await client.query(
        `INSERT INTO listening_channel_key (singleton, id, public_key, ciphertext, created_by)
         VALUES (true, $1, $2, $3, $4) ON CONFLICT DO NOTHING`,
        [key.id, key.publicKey, key.ciphertext, key.createdBy],
      )
      if ((result.rowCount ?? 0) === 0) return false
      await insertEnvelopes(client, envelopes)
      return true
    })
  }

  async recoveryHolder(): Promise<RecoveryHolderRow | undefined> {
    const { rows } = await this.pool.query('SELECT person_id, set_by, set_at FROM listening_recovery_holder')
    const row = rows[0]
    return row ? { personId: row.person_id, setBy: row.set_by, setAt: iso(row.set_at) } : undefined
  }

  async setRecoveryHolder(personId: string, setBy: string): Promise<boolean> {
    return this.transaction(async (client) => {
      const current = await client.query('SELECT person_id FROM listening_recovery_holder FOR UPDATE')
      if (current.rows[0]?.person_id === personId) return false
      await client.query(
        `INSERT INTO listening_recovery_holder (singleton, person_id, set_by, set_at) VALUES (true, $1, $2, now())
         ON CONFLICT (singleton) DO UPDATE SET person_id = EXCLUDED.person_id, set_by = EXCLUDED.set_by,
           set_at = EXCLUDED.set_at`,
        [personId, setBy],
      )
      await this.retireRecoveryKey(client)
      return true
    })
  }

  private async retireRecoveryKey(db: Queryable): Promise<void> {
    const { rows } = await db.query<{ id: string }>(
      'UPDATE listening_recovery_keys SET retired_at = now() WHERE retired_at IS NULL RETURNING id',
    )
    for (const row of rows)
      await db.query("DELETE FROM listening_envelopes WHERE holder_kind = 'recovery' AND holder_id = $1", [
        row.id,
      ])
  }

  async activeRecoveryKey(): Promise<RecoveryKeyRow | undefined> {
    const { rows } = await this.pool.query('SELECT * FROM listening_recovery_keys WHERE retired_at IS NULL')
    return rows[0] ? recoveryKeyFrom(rows[0]) : undefined
  }

  async registerRecoveryKey(row: { id: string; holderId: string; publicKey: string }): Promise<void> {
    await this.transaction(async (client) => {
      await this.retireRecoveryKey(client)
      await client.query(
        'INSERT INTO listening_recovery_keys (id, holder_id, public_key) VALUES ($1, $2, $3)',
        [row.id, row.holderId, row.publicKey],
      )
    })
  }

  async createRequest(request: {
    id: string
    personId: string
    keyId: string
    publicKey: string
    wrap: KeyWrap
    device: string | null
  }): Promise<void> {
    await this.transaction(async (client) => {
      await client.query(
        "UPDATE listening_recovery_requests SET status = 'cancelled', closed_at = now() WHERE person_id = $1 AND status = 'open'",
        [request.personId],
      )
      await client.query(
        `INSERT INTO listening_recovery_requests (id, person_id, key_id, public_key, wrap, device)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          request.id,
          request.personId,
          request.keyId,
          request.publicKey,
          JSON.stringify(request.wrap),
          request.device,
        ],
      )
    })
  }

  async openRequests(): Promise<RecoveryRequestRow[]> {
    const { rows } = await this.pool.query(
      "SELECT * FROM listening_recovery_requests WHERE status = 'open' ORDER BY created_at, id",
    )
    return rows.map(requestFrom)
  }

  async request(id: string): Promise<RecoveryRequestRow | undefined> {
    const { rows } = await this.pool.query('SELECT * FROM listening_recovery_requests WHERE id = $1', [id])
    return rows[0] ? requestFrom(rows[0]) : undefined
  }

  async cancelRequest(id: string, personId: string): Promise<boolean> {
    const result = await this.pool.query(
      `UPDATE listening_recovery_requests SET status = 'cancelled', closed_at = now()
       WHERE id = $1 AND person_id = $2 AND status = 'open'`,
      [id, personId],
    )
    return (result.rowCount ?? 0) > 0
  }

  async completeRequest(
    request: RecoveryRequestRow,
    wrapId: string,
    recoveryKeyId: string,
  ): Promise<boolean> {
    return this.transaction(async (client) => {
      const claimed = await client.query(
        `UPDATE listening_recovery_requests SET status = 'completed', closed_at = now()
         WHERE id = $1 AND status = 'open'`,
        [request.id],
      )
      if ((claimed.rowCount ?? 0) === 0) return false
      const previous = await client.query<{ id: string }>(
        'DELETE FROM listening_recipient_keys WHERE person_id = $1 RETURNING id',
        [request.personId],
      )
      for (const row of previous.rows)
        await client.query(
          "DELETE FROM listening_envelopes WHERE holder_kind = 'recipient' AND holder_id = $1",
          [row.id],
        )
      await client.query(
        'INSERT INTO listening_recipient_keys (id, person_id, public_key) VALUES ($1, $2, $3)',
        [request.keyId, request.personId, request.publicKey],
      )
      await insertWrap(client, wrapId, request.keyId, request.wrap)
      await client.query('UPDATE listening_recovery_keys SET uses = uses + 1 WHERE id = $1', [recoveryKeyId])
      return true
    })
  }

  async envelopesFor(
    holderKind: HolderKind,
    holderId: string,
    subjects: readonly SealSubject[],
  ): Promise<Map<string, string>> {
    const out = new Map<string, string>()
    if (subjects.length === 0) return out
    const { rows } = await this.pool.query(
      `SELECT subject_kind, subject_id, field, wrapped_key FROM listening_envelopes
       WHERE holder_kind = $1 AND holder_id = $2 AND subject_id = ANY($3::uuid[])`,
      [holderKind, holderId, [...new Set(subjects.map((subject) => subject.id))]],
    )
    for (const row of rows)
      out.set(subjectKey({ kind: row.subject_kind, id: row.subject_id, field: row.field }), row.wrapped_key)
    return out
  }

  async envelopeOf(
    subject: SealSubject,
    holderKind: HolderKind,
    holderId: string,
  ): Promise<string | undefined> {
    const { rows } = await this.pool.query<{ wrapped_key: string }>(
      `SELECT wrapped_key FROM listening_envelopes
       WHERE subject_kind = $1 AND subject_id = $2 AND field = $3 AND holder_kind = $4 AND holder_id = $5`,
      [subject.kind, subject.id, subject.field, holderKind, holderId],
    )
    return rows[0]?.wrapped_key
  }

  async holdersOf(subject: SealSubject): Promise<{ holderKind: HolderKind; holderId: string }[]> {
    const { rows } = await this.pool.query<{ holder_kind: HolderKind; holder_id: string }>(
      'SELECT holder_kind, holder_id FROM listening_envelopes WHERE subject_kind = $1 AND subject_id = $2 AND field = $3',
      [subject.kind, subject.id, subject.field],
    )
    return rows.map((row) => ({ holderKind: row.holder_kind, holderId: row.holder_id }))
  }

  async reporterKeys(reportIds: readonly string[]): Promise<Map<string, string>> {
    if (reportIds.length === 0) return new Map()
    const { rows } = await this.pool.query<{ id: string; reporter_public_key: string }>(
      'SELECT id, reporter_public_key FROM listening_reports WHERE id = ANY($1::uuid[]) AND reporter_public_key IS NOT NULL',
      [[...new Set(reportIds)]],
    )
    return new Map(rows.map((row) => [row.id, row.reporter_public_key]))
  }

  async insertEnvelopes(envelopes: readonly EnvelopeRow[]): Promise<number> {
    return this.transaction((client) => insertEnvelopes(client, envelopes))
  }

  async item(
    subject: SealSubject,
  ): Promise<{ reportId: string | null; excluded: string[]; reporterReads: boolean } | undefined> {
    const { rows } = await this.pool.query<{
      report_id: string | null
      excluded: string[]
      reporter_reads: boolean
    }>(
      'SELECT report_id, excluded, reporter_reads FROM listening_sealed_items WHERE kind = $1 AND subject_id = $2 AND field = $3',
      [subject.kind, subject.id, subject.field],
    )
    const row = rows[0]
    return row
      ? { reportId: row.report_id, excluded: row.excluded, reporterReads: row.reporter_reads }
      : undefined
  }

  async pending(
    viewerKeyId: string,
    target: Target,
    exclusion: { report: string; case: string } | null,
    limit: number,
  ): Promise<PendingItem[]> {
    const params: unknown[] = [viewerKeyId]
    const param = (value: unknown) => {
      params.push(value)
      return `$${params.length}`
    }
    const holderMatch =
      target.kind === 'reporter'
        ? "te.holder_kind = 'reporter' AND te.holder_id = i.report_id"
        : `te.holder_kind = ${param(target.kind)} AND te.holder_id = ${param(target.id)}`
    const excluded = exclusion
      ? `AND NOT (i.excluded @> ARRAY[CASE WHEN i.kind IN ('case', 'audio') THEN ${param(exclusion.case)} ELSE ${param(exclusion.report)} END]::text[])`
      : ''
    const reporterFilter =
      target.kind === 'reporter'
        ? 'AND i.reporter_reads AND EXISTS (SELECT 1 FROM listening_reports rr WHERE rr.id = i.report_id AND rr.reporter_public_key IS NOT NULL)'
        : ''
    const limitParam = param(limit)
    const { rows } = await this.pool.query<{
      kind: SubjectKind
      subject_id: string
      field: string
      wrapped_key: string
      report_id: string | null
    }>(
      `SELECT i.kind, i.subject_id, i.field, i.report_id, ve.wrapped_key
       FROM listening_sealed_items i
       JOIN listening_envelopes ve ON ve.subject_kind = i.kind AND ve.subject_id = i.subject_id
         AND ve.field = i.field AND ve.holder_kind = 'recipient' AND ve.holder_id = $1
       WHERE NOT EXISTS (
         SELECT 1 FROM listening_envelopes te
         WHERE te.subject_kind = i.kind AND te.subject_id = i.subject_id AND te.field = i.field AND ${holderMatch}
       ) ${excluded} ${reporterFilter}
       ORDER BY i.kind, i.subject_id, i.field
       LIMIT ${limitParam}`,
      params,
    )
    return rows.map((row) => ({
      subject: { kind: row.kind, id: row.subject_id, field: row.field },
      viewerWrapped: row.wrapped_key,
      reportId: row.report_id,
    }))
  }

  async missingFor(
    sourceHolder: Target,
    target: Target,
    exclusion: { report: string; case: string },
    limit: number,
  ): Promise<PendingItem[]> {
    const { rows } = await this.pool.query<{
      kind: SubjectKind
      subject_id: string
      field: string
      wrapped_key: string
      report_id: string | null
    }>(
      `SELECT i.kind, i.subject_id, i.field, i.report_id, se.wrapped_key
       FROM listening_sealed_items i
       JOIN listening_envelopes se ON se.subject_kind = i.kind AND se.subject_id = i.subject_id
         AND se.field = i.field AND se.holder_kind = $1 AND se.holder_id = $2
       WHERE NOT EXISTS (
         SELECT 1 FROM listening_envelopes te
         WHERE te.subject_kind = i.kind AND te.subject_id = i.subject_id AND te.field = i.field
           AND te.holder_kind = $3 AND te.holder_id = $4
       ) AND NOT (i.excluded @> ARRAY[CASE WHEN i.kind IN ('case', 'audio') THEN $5 ELSE $6 END]::text[])
       ORDER BY i.kind, i.subject_id, i.field
       LIMIT $7`,
      [sourceHolder.kind, sourceHolder.id, target.kind, target.id, exclusion.case, exclusion.report, limit],
    )
    return rows.map((row) => ({
      subject: { kind: row.kind, id: row.subject_id, field: row.field },
      viewerWrapped: row.wrapped_key,
      reportId: row.report_id,
    }))
  }
}

export const subjectKey = (subject: SealSubject) => `${subject.kind}:${subject.id}:${subject.field}`
