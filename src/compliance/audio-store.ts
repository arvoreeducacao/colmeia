import type { Pool } from '../db/pool.js'
import { type EnvelopeRow, insertEnvelopes } from '../listening/e2e-store.js'

export type AudioRow = {
  id: string
  caseId: string
  channelKeyId: string
  objectKey: string
  byteSize: number
  sha256: string
  contentType: string
  status: 'pending' | 'ready'
  expiresAt: string
}

export type AudioCase = { id: string; hasCiphertext: boolean }

export type NewAudio = Omit<AudioRow, 'status'>

type Db = {
  id: string
  case_id: string
  channel_key_id: string
  object_key: string
  byte_size: string
  sha256: string
  content_type: string
  status: 'pending' | 'ready'
  expires_at: Date
}

const audioFrom = (row: Db): AudioRow => ({
  id: row.id,
  caseId: row.case_id,
  channelKeyId: row.channel_key_id,
  objectKey: row.object_key,
  byteSize: Number(row.byte_size),
  sha256: row.sha256,
  contentType: row.content_type,
  status: row.status,
  expiresAt: row.expires_at.toISOString(),
})

export type Reservation =
  { status: 'reserved'; replaced: string | null } | { status: 'exists' } | { status: 'conflict' }

export class ComplianceAudioStore {
  constructor(private readonly pool: Pool) {}

  async caseByDedupe(dedupeKey: string): Promise<AudioCase | undefined> {
    const { rows } = await this.pool.query<{ id: string; has_ciphertext: boolean }>(
      'SELECT id, ciphertext IS NOT NULL AS has_ciphertext FROM compliance_cases WHERE dedupe_key = $1',
      [dedupeKey],
    )
    return rows[0] ? { id: rows[0].id, hasCiphertext: rows[0].has_ciphertext } : undefined
  }

  async byId(id: string): Promise<AudioRow | undefined> {
    const { rows } = await this.pool.query<Db>('SELECT * FROM compliance_audio WHERE id = $1', [id])
    return rows[0] ? audioFrom(rows[0]) : undefined
  }

  async readyOf(caseId: string): Promise<AudioRow | undefined> {
    const { rows } = await this.pool.query<Db>(
      "SELECT * FROM compliance_audio WHERE case_id = $1 AND status = 'ready'",
      [caseId],
    )
    return rows[0] ? audioFrom(rows[0]) : undefined
  }

  async participantsOf(caseId: string): Promise<string[] | undefined> {
    const { rows } = await this.pool.query<{ participants_index: string[] }>(
      'SELECT participants_index FROM compliance_cases WHERE id = $1 AND ciphertext IS NOT NULL',
      [caseId],
    )
    return rows[0]?.participants_index
  }

  async reserve(audio: NewAudio, channelEnvelope: EnvelopeRow): Promise<Reservation> {
    const client = await this.pool.connect()
    try {
      await client.query('BEGIN')
      const current = await client.query<Db>('SELECT * FROM compliance_audio WHERE case_id = $1 FOR UPDATE', [
        audio.caseId,
      ])
      const row = current.rows[0]
      if (row?.status === 'ready') {
        await client.query('ROLLBACK')
        return { status: 'exists' }
      }
      if (row) {
        await client.query('DELETE FROM compliance_audio WHERE id = $1', [row.id])
        await client.query(
          "DELETE FROM listening_envelopes WHERE subject_kind = 'audio' AND subject_id = $1",
          [row.id],
        )
      }
      const inserted = await client.query(
        `INSERT INTO compliance_audio
           (id, case_id, channel_key_id, object_key, byte_size, sha256, content_type, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT DO NOTHING`,
        [
          audio.id,
          audio.caseId,
          audio.channelKeyId,
          audio.objectKey,
          audio.byteSize,
          audio.sha256,
          audio.contentType,
          audio.expiresAt,
        ],
      )
      if ((inserted.rowCount ?? 0) === 0) {
        await client.query('ROLLBACK')
        return { status: 'conflict' }
      }
      await insertEnvelopes(client, [channelEnvelope])
      await client.query('COMMIT')
      return {
        status: 'reserved',
        replaced: row && row.object_key !== audio.objectKey ? row.object_key : null,
      }
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }
  }

  async markReady(id: string): Promise<boolean> {
    const result = await this.pool.query(
      "UPDATE compliance_audio SET status = 'ready', completed_at = now() WHERE id = $1 AND status = 'pending'",
      [id],
    )
    return (result.rowCount ?? 0) > 0
  }

  async channelEnvelopeOf(audioId: string, channelKeyId: string): Promise<string | undefined> {
    const { rows } = await this.pool.query<{ wrapped_key: string }>(
      `SELECT wrapped_key FROM listening_envelopes
       WHERE subject_kind = 'audio' AND subject_id = $1 AND field = 'content'
         AND holder_kind = 'channel' AND holder_id = $2`,
      [audioId, channelKeyId],
    )
    return rows[0]?.wrapped_key
  }

  async stalePending(before: Date): Promise<AudioRow[]> {
    const { rows } = await this.pool.query<Db>(
      "SELECT * FROM compliance_audio WHERE status = 'pending' AND expires_at < $1 ORDER BY expires_at LIMIT 50",
      [before],
    )
    return rows.map(audioFrom)
  }

  async drop(id: string): Promise<void> {
    await this.pool.query('DELETE FROM compliance_audio WHERE id = $1', [id])
    await this.pool.query(
      "DELETE FROM listening_envelopes WHERE subject_kind = 'audio' AND subject_id = $1",
      [id],
    )
  }

  async discardCase(
    caseId: string,
  ): Promise<{ audioObjectKey: string | null; caseObjectKey: string } | undefined> {
    const client = await this.pool.connect()
    try {
      await client.query('BEGIN')
      const found = await client.query<{ object_key: string }>(
        'SELECT object_key FROM compliance_cases WHERE id = $1 FOR UPDATE',
        [caseId],
      )
      if (!found.rows[0]) {
        await client.query('ROLLBACK')
        return undefined
      }
      const audio = await client.query<{ id: string; object_key: string }>(
        'SELECT id, object_key FROM compliance_audio WHERE case_id = $1',
        [caseId],
      )
      for (const row of audio.rows)
        await client.query(
          "DELETE FROM listening_envelopes WHERE subject_kind = 'audio' AND subject_id = $1",
          [row.id],
        )
      await client.query("DELETE FROM listening_envelopes WHERE subject_kind = 'case' AND subject_id = $1", [
        caseId,
      ])
      await client.query('DELETE FROM compliance_cases WHERE id = $1', [caseId])
      await client.query('COMMIT')
      return { audioObjectKey: audio.rows[0]?.object_key ?? null, caseObjectKey: found.rows[0].object_key }
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }
  }
}

export const audioObjectKeyOf = (caseId: string, audioId: string) => `audio/${caseId}/${audioId}.bin`
