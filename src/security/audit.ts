import type { Tier } from '../core/types.js'
import type { Pool } from '../db/pool.js'

export type Reader = { personId: string; purpose: string } | { agent: string; purpose: string }

export type SubjectKind = 'person' | 'candidate' | 'survey' | 'report' | 'prospect' | 'security_question'

export type Subject = { kind: SubjectKind; id: string }

export type AuditEntry = {
  reader: Reader
  subject: Subject
  field: string
  tier: Tier
  allowed: boolean
}

export type ReadAuditRow = {
  viewerId: string | null
  agent: string | null
  subjectKind: SubjectKind
  subjectId: string
  field: string
  tier: Tier
  purpose: string
  allowed: boolean
  readAt: string
}

export class ReadAudit {
  constructor(private readonly pool: Pool) {}

  async record(entries: readonly AuditEntry[]): Promise<void> {
    if (entries.length === 0) return
    const values: unknown[] = []
    const rows = entries.map((entry) => {
      const base = values.length
      values.push(
        'personId' in entry.reader ? entry.reader.personId : null,
        'agent' in entry.reader ? entry.reader.agent : null,
        entry.subject.kind,
        entry.subject.id,
        entry.field,
        entry.tier,
        entry.reader.purpose,
        entry.allowed,
      )
      return `(${Array.from({ length: 8 }, (_, index) => `$${base + index + 1}`).join(', ')})`
    })
    await this.pool.query(
      `INSERT INTO read_audit (viewer_id, agent, subject_kind, subject_id, field, tier, purpose, allowed)
       VALUES ${rows.join(', ')}`,
      values,
    )
  }

  async listForSubject(subject: Subject): Promise<ReadAuditRow[]> {
    const { rows } = await this.pool.query<{
      viewer_id: string | null
      agent: string | null
      subject_kind: SubjectKind
      subject_id: string
      field: string
      tier: Tier
      purpose: string
      allowed: boolean
      read_at: Date
    }>(
      `SELECT viewer_id, agent, subject_kind, subject_id, field, tier, purpose, allowed, read_at FROM read_audit
       WHERE subject_kind = $1 AND subject_id = $2 ORDER BY read_at DESC, id DESC`,
      [subject.kind, subject.id],
    )
    return rows.map((row) => ({
      viewerId: row.viewer_id,
      agent: row.agent,
      subjectKind: row.subject_kind,
      subjectId: row.subject_id,
      field: row.field,
      tier: row.tier,
      purpose: row.purpose,
      allowed: row.allowed,
      readAt: row.read_at.toISOString(),
    }))
  }
}
