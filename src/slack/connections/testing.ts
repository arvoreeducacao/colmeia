import type { NewSlackConnection, SlackConnection, SlackConnectionStore } from './store.js'

type Row = NewSlackConnection & { connectedAt: Date; revokedAt: Date | null }

export function createMemorySlackConnectionStore(now: () => Date = () => new Date()): SlackConnectionStore & {
  rows: Row[]
} {
  const rows: Row[] = []
  const activeOf = (personId: string) => rows.find((row) => row.personId === personId && !row.revokedAt)
  return {
    rows,
    async active(personId): Promise<SlackConnection | undefined> {
      const row = activeOf(personId)
      if (!row) return undefined
      return {
        personId: row.personId,
        slackUserId: row.slackUserId,
        slackTeamId: row.slackTeamId,
        scopes: row.scopes.split(' ').filter(Boolean),
        connectedAt: row.connectedAt.toISOString(),
      }
    },
    async sealedToken(personId) {
      return activeOf(personId)?.tokenCipher
    },
    async replace(connection) {
      const previous = activeOf(connection.personId)
      if (previous) {
        previous.revokedAt = now()
        previous.tokenCipher = ''
      }
      rows.push({ ...connection, connectedAt: now(), revokedAt: null })
    },
    async revoke(personId) {
      const row = activeOf(personId)
      if (!row) return false
      row.revokedAt = now()
      row.tokenCipher = ''
      return true
    },
    async listSealed() {
      return rows
        .filter((row) => !row.revokedAt)
        .map((row) => ({
          personId: row.personId,
          slackUserId: row.slackUserId,
          tokenCipher: row.tokenCipher,
        }))
    },
  }
}
