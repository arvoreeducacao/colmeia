import { createHash, randomBytes, randomUUID } from 'node:crypto'
import type { Pool } from '../db/pool.js'

export type McpClient = { id: string; name: string; redirectUris: string[]; createdAt: string }

export type GrantKind = 'code' | 'access' | 'refresh'

export type GrantInput = {
  clientId: string
  personId: string
  scope: string
  redirectUri?: string | null
  codeChallenge?: string | null
}

export type Grant = Required<GrantInput> & { kind: GrantKind; expiresAt: Date }

export type OAuthStore = {
  addClient(input: { name: string; redirectUris: string[] }): Promise<McpClient>
  getClient(id: string): Promise<McpClient | undefined>
  issue(kind: GrantKind, input: GrantInput, ttlMs: number): Promise<string>
  take(kind: GrantKind, token: string): Promise<Grant | undefined>
  find(kind: GrantKind, token: string): Promise<Grant | undefined>
  revoke(token: string): Promise<void>
}

const prefixes: Record<GrantKind, string> = { code: 'mcp_ac_', access: 'mcp_at_', refresh: 'mcp_rt_' }

export const hashToken = (token: string) => createHash('sha256').update(token).digest('base64url')

const newToken = (kind: GrantKind) => `${prefixes[kind]}${randomBytes(32).toString('base64url')}`

const newClientId = () => `mcp_client_${randomUUID().replaceAll('-', '')}`

type GrantRow = {
  kind: GrantKind
  client_id: string
  person_id: string
  redirect_uri: string | null
  code_challenge: string | null
  scope: string
  expires_at: Date
}

const grantOf = (row: GrantRow): Grant => ({
  kind: row.kind,
  clientId: row.client_id,
  personId: row.person_id,
  redirectUri: row.redirect_uri,
  codeChallenge: row.code_challenge,
  scope: row.scope,
  expiresAt: row.expires_at,
})

export function createPostgresOAuthStore(pool: Pool, now: () => number = Date.now): OAuthStore {
  return {
    async addClient({ name, redirectUris }) {
      const { rows } = await pool.query<{ id: string; created_at: Date }>(
        'INSERT INTO mcp_clients (id, name, redirect_uris) VALUES ($1, $2, $3) RETURNING id, created_at',
        [newClientId(), name, redirectUris],
      )
      const row = rows[0] as { id: string; created_at: Date }
      return { id: row.id, name, redirectUris, createdAt: row.created_at.toISOString() }
    },
    async getClient(id) {
      const { rows } = await pool.query<{
        id: string
        name: string
        redirect_uris: string[]
        created_at: Date
      }>('SELECT id, name, redirect_uris, created_at FROM mcp_clients WHERE id = $1', [id])
      const row = rows[0]
      return row
        ? {
            id: row.id,
            name: row.name,
            redirectUris: row.redirect_uris,
            createdAt: row.created_at.toISOString(),
          }
        : undefined
    },
    async issue(kind, input, ttlMs) {
      const at = new Date(now())
      await pool.query('DELETE FROM mcp_grants WHERE expires_at < $1', [at])
      const token = newToken(kind)
      await pool.query(
        `INSERT INTO mcp_grants (token_hash, kind, client_id, person_id, redirect_uri, code_challenge, scope, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          hashToken(token),
          kind,
          input.clientId,
          input.personId,
          input.redirectUri ?? null,
          input.codeChallenge ?? null,
          input.scope,
          new Date(at.getTime() + ttlMs),
        ],
      )
      return token
    },
    async take(kind, token) {
      const { rows } = await pool.query<GrantRow>(
        'DELETE FROM mcp_grants WHERE token_hash = $1 AND kind = $2 RETURNING *',
        [hashToken(token), kind],
      )
      const row = rows[0]
      return row && row.expires_at.getTime() > now() ? grantOf(row) : undefined
    },
    async find(kind, token) {
      const { rows } = await pool.query<GrantRow>(
        'SELECT * FROM mcp_grants WHERE token_hash = $1 AND kind = $2 AND expires_at > $3',
        [hashToken(token), kind, new Date(now())],
      )
      return rows[0] ? grantOf(rows[0]) : undefined
    },
    async revoke(token) {
      await pool.query('DELETE FROM mcp_grants WHERE token_hash = $1', [hashToken(token)])
    },
  }
}

export function createInMemoryOAuthStore(now: () => number = Date.now): OAuthStore {
  const clients = new Map<string, McpClient>()
  const grants = new Map<string, Grant>()
  const live = (grant: Grant | undefined, kind: GrantKind) =>
    grant && grant.kind === kind && grant.expiresAt.getTime() > now() ? grant : undefined
  return {
    async addClient({ name, redirectUris }) {
      const client = { id: newClientId(), name, redirectUris, createdAt: new Date(now()).toISOString() }
      clients.set(client.id, client)
      return client
    },
    async getClient(id) {
      return clients.get(id)
    },
    async issue(kind, input, ttlMs) {
      const token = newToken(kind)
      grants.set(hashToken(token), {
        kind,
        clientId: input.clientId,
        personId: input.personId,
        scope: input.scope,
        redirectUri: input.redirectUri ?? null,
        codeChallenge: input.codeChallenge ?? null,
        expiresAt: new Date(now() + ttlMs),
      })
      return token
    },
    async take(kind, token) {
      const hash = hashToken(token)
      const grant = grants.get(hash)
      if (grant?.kind !== kind) return undefined
      grants.delete(hash)
      return live(grant, kind)
    },
    async find(kind, token) {
      return live(grants.get(hashToken(token)), kind)
    },
    async revoke(token) {
      grants.delete(hashToken(token))
    },
  }
}
