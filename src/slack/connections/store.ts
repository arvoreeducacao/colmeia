import { randomUUID } from 'node:crypto'
import type { Pool } from '../../db/pool.js'

export type SlackConnection = {
  personId: string
  slackUserId: string
  slackTeamId: string
  scopes: string[]
  connectedAt: string
}

export type NewSlackConnection = {
  personId: string
  slackUserId: string
  slackTeamId: string
  scopes: string
  tokenCipher: string
}

export type SealedSlackConnection = { personId: string; slackUserId: string; tokenCipher: string }

export type SlackConnectionStore = {
  active(personId: string): Promise<SlackConnection | undefined>
  sealedToken(personId: string): Promise<string | undefined>
  replace(connection: NewSlackConnection): Promise<void>
  revoke(personId: string): Promise<boolean>
  listSealed(): Promise<SealedSlackConnection[]>
}

type ConnectionRow = {
  person_id: string
  slack_user_id: string
  slack_team_id: string
  scopes: string
  connected_at: Date
}

export class PostgresSlackConnectionStore implements SlackConnectionStore {
  constructor(private readonly pool: Pool) {}

  async active(personId: string): Promise<SlackConnection | undefined> {
    const { rows } = await this.pool.query<ConnectionRow>(
      `SELECT person_id, slack_user_id, slack_team_id, scopes, connected_at
       FROM slack_connections WHERE person_id = $1 AND revoked_at IS NULL`,
      [personId],
    )
    const row = rows[0]
    if (!row) return undefined
    return {
      personId: row.person_id,
      slackUserId: row.slack_user_id,
      slackTeamId: row.slack_team_id,
      scopes: row.scopes.split(' ').filter(Boolean),
      connectedAt: row.connected_at.toISOString(),
    }
  }

  async sealedToken(personId: string): Promise<string | undefined> {
    const { rows } = await this.pool.query<{ token_cipher: string }>(
      'SELECT token_cipher FROM slack_connections WHERE person_id = $1 AND revoked_at IS NULL',
      [personId],
    )
    return rows[0]?.token_cipher
  }

  async replace(connection: NewSlackConnection): Promise<void> {
    const client = await this.pool.connect()
    try {
      await client.query('BEGIN')
      await client.query(
        `UPDATE slack_connections SET revoked_at = now(), token_cipher = NULL
         WHERE person_id = $1 AND revoked_at IS NULL`,
        [connection.personId],
      )
      await client.query(
        `INSERT INTO slack_connections (id, person_id, slack_user_id, slack_team_id, scopes, token_cipher)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          randomUUID(),
          connection.personId,
          connection.slackUserId,
          connection.slackTeamId,
          connection.scopes,
          connection.tokenCipher,
        ],
      )
      await client.query('COMMIT')
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }
  }

  async revoke(personId: string): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      `UPDATE slack_connections SET revoked_at = now(), token_cipher = NULL
       WHERE person_id = $1 AND revoked_at IS NULL`,
      [personId],
    )
    return (rowCount ?? 0) > 0
  }

  async listSealed(): Promise<SealedSlackConnection[]> {
    const { rows } = await this.pool.query<{
      person_id: string
      slack_user_id: string
      token_cipher: string
    }>(
      `SELECT c.person_id, c.slack_user_id, c.token_cipher FROM slack_connections c
       JOIN people p ON p.id = c.person_id AND p.status <> 'offboarded'
       WHERE c.revoked_at IS NULL ORDER BY c.connected_at`,
    )
    return rows.map((row) => ({
      personId: row.person_id,
      slackUserId: row.slack_user_id,
      tokenCipher: row.token_cipher,
    }))
  }
}
