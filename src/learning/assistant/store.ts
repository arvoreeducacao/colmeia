import type { Pool } from '../../db/pool.js'
import type { Reader } from '../../security/audit.js'
import type { FieldVault, SealedRef } from '../../security/vault.js'
import type { Verdict } from './triage.js'

export type SecurityQuestion = { id: string; text: string; verdict: Verdict; askedAt: string }

export type QuestionStore = {
  add(question: SecurityQuestion): Promise<void>
  list(reader: Reader, limit: number): Promise<SecurityQuestion[]>
}

export class InMemoryQuestionStore implements QuestionStore {
  private readonly saved: SecurityQuestion[] = []

  async add(question: SecurityQuestion) {
    this.saved.unshift(question)
  }

  async list(_reader: Reader, limit: number) {
    return this.saved.slice(0, limit)
  }
}

const questionRef = (id: string): SealedRef => ({
  subject: { kind: 'security_question', id },
  field: 'security_question',
  tier: 'development',
})

export function createPostgresQuestionStore(pool: Pool, vault: FieldVault): QuestionStore {
  return {
    async add({ id, text, verdict, askedAt }) {
      await pool.query(
        'INSERT INTO learning_security_questions (id, question, verdict, asked_at) VALUES ($1, $2, $3, $4)',
        [id, await vault.seal(questionRef(id), text), verdict, askedAt],
      )
    },

    async list(reader, limit) {
      const { rows } = await pool.query<{ id: string; question: string; verdict: Verdict; asked_at: Date }>(
        `SELECT id, question, verdict, asked_at FROM learning_security_questions
         ORDER BY asked_at DESC, id LIMIT $1`,
        [limit],
      )
      const opened = await vault.read(
        reader,
        rows.map((row) => ({ ...questionRef(row.id), sealed: row.question })),
      )
      return rows.map((row, index) => ({
        id: row.id,
        text: opened[index] ?? '',
        verdict: row.verdict,
        askedAt: row.asked_at.toISOString(),
      }))
    },
  }
}
