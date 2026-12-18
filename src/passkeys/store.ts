import type { Pool } from '../db/pool.js'

export type PasskeyPurpose = 'registration' | 'authentication'

export type PasskeyRow = {
  credentialId: string
  personId: string
  publicKey: Uint8Array
  counter: number
  transports: string[]
  createdAt: string
}

type PasskeyRecord = {
  credential_id: string
  person_id: string
  public_key: Buffer
  counter: string
  transports: string[]
  created_at: Date
}

const toRow = (row: PasskeyRecord): PasskeyRow => ({
  credentialId: row.credential_id,
  personId: row.person_id,
  publicKey: new Uint8Array(row.public_key),
  counter: Number(row.counter),
  transports: row.transports,
  createdAt: row.created_at.toISOString(),
})

export class PasskeyStore {
  constructor(private readonly pool: Pool) {}

  async forPerson(personId: string): Promise<PasskeyRow[]> {
    const { rows } = await this.pool.query<PasskeyRecord>(
      'SELECT * FROM passkey_credentials WHERE person_id = $1 ORDER BY created_at, credential_id',
      [personId],
    )
    return rows.map(toRow)
  }

  async find(personId: string, credentialId: string): Promise<PasskeyRow | undefined> {
    const { rows } = await this.pool.query<PasskeyRecord>(
      'SELECT * FROM passkey_credentials WHERE person_id = $1 AND credential_id = $2',
      [personId, credentialId],
    )
    return rows[0] ? toRow(rows[0]) : undefined
  }

  async add(row: Omit<PasskeyRow, 'createdAt'>): Promise<boolean> {
    const result = await this.pool.query(
      `INSERT INTO passkey_credentials (credential_id, person_id, public_key, counter, transports)
       VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING`,
      [row.credentialId, row.personId, Buffer.from(row.publicKey), row.counter, row.transports],
    )
    return (result.rowCount ?? 0) > 0
  }

  async setCounter(credentialId: string, counter: number): Promise<void> {
    await this.pool.query('UPDATE passkey_credentials SET counter = $2 WHERE credential_id = $1', [
      credentialId,
      counter,
    ])
  }

  async remove(personId: string, credentialId: string): Promise<boolean> {
    const result = await this.pool.query(
      'DELETE FROM passkey_credentials WHERE person_id = $1 AND credential_id = $2',
      [personId, credentialId],
    )
    return (result.rowCount ?? 0) > 0
  }

  async removeAll(personId: string): Promise<number> {
    const result = await this.pool.query('DELETE FROM passkey_credentials WHERE person_id = $1', [personId])
    return result.rowCount ?? 0
  }

  async roleGrantedAt(personId: string, role: string): Promise<Date | undefined> {
    const { rows } = await this.pool.query<{ granted_at: Date }>(
      'SELECT granted_at FROM person_roles WHERE person_id = $1 AND role = $2',
      [personId, role],
    )
    return rows[0]?.granted_at
  }

  async saveChallenge(
    tokenHash: string,
    purpose: PasskeyPurpose,
    challenge: string,
    expiresAt: Date,
  ): Promise<void> {
    await this.pool.query(
      `INSERT INTO passkey_challenges (token_hash, purpose, challenge, expires_at)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (token_hash, purpose) DO UPDATE SET challenge = $3, expires_at = $4`,
      [tokenHash, purpose, challenge, expiresAt],
    )
  }

  async takeChallenge(tokenHash: string, purpose: PasskeyPurpose, now: Date): Promise<string | undefined> {
    const { rows } = await this.pool.query<{ challenge: string; expires_at: Date }>(
      'DELETE FROM passkey_challenges WHERE token_hash = $1 AND purpose = $2 RETURNING challenge, expires_at',
      [tokenHash, purpose],
    )
    const row = rows[0]
    return row && row.expires_at > now ? row.challenge : undefined
  }
}
