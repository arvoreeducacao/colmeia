import { randomUUID } from 'node:crypto'
import type { Pool } from '../db/pool.js'

export type ApprovalDecision = 'approved' | 'rejected'

export type Approval = {
  id: string
  flow: string
  point: string
  subjectRef: string
  decision: ApprovalDecision
  reason: string | null
  decidedBy: string
  decidedAt: string
}

export type LessonKind = 'rejection' | 'correction' | 'instruction'

export type Lesson = {
  id: string
  flow: string
  step: string
  scopeRef: string
  kind: LessonKind
  lesson: string
  authorId: string | null
  createdAt: string
}

type ApprovalRow = {
  id: string
  flow: string
  point: string
  subject_ref: string
  decision: ApprovalDecision
  reason: string | null
  decided_by: string
  decided_at: Date
}

type LessonRow = {
  id: string
  flow: string
  step: string
  scope_ref: string
  kind: LessonKind
  lesson: string
  author_id: string | null
  created_at: Date
}

export class FlowStore {
  constructor(private readonly pool: Pool) {}

  async recordApproval(input: Omit<Approval, 'id' | 'decidedAt'>): Promise<Approval> {
    const { rows } = await this.pool.query<ApprovalRow>(
      `INSERT INTO flow_approvals (id, flow, point, subject_ref, decision, reason, decided_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [
        randomUUID(),
        input.flow,
        input.point,
        input.subjectRef,
        input.decision,
        input.reason,
        input.decidedBy,
      ],
    )
    return approvalFromRow(rows[0] as ApprovalRow)
  }

  async listApprovals(subjectRef: string): Promise<Approval[]> {
    const { rows } = await this.pool.query<ApprovalRow>(
      'SELECT * FROM flow_approvals WHERE subject_ref = $1 ORDER BY decided_at, id',
      [subjectRef],
    )
    return rows.map(approvalFromRow)
  }

  async addLesson(input: Omit<Lesson, 'id' | 'createdAt'>): Promise<Lesson> {
    const { rows } = await this.pool.query<LessonRow>(
      `INSERT INTO flow_lessons (id, flow, step, scope_ref, kind, lesson, author_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [randomUUID(), input.flow, input.step, input.scopeRef, input.kind, input.lesson, input.authorId],
    )
    return lessonFromRow(rows[0] as LessonRow)
  }

  async deleteLessons(ids: readonly string[]): Promise<void> {
    if (ids.length === 0) return
    await this.pool.query('DELETE FROM flow_lessons WHERE id = ANY($1::uuid[])', [[...ids]])
  }

  async listLessons(query: {
    flow: string
    step: string
    scopeRefs: string[]
    limit?: number
  }): Promise<Lesson[]> {
    if (query.scopeRefs.length === 0) return []
    const { rows } = await this.pool.query<LessonRow>(
      `SELECT * FROM flow_lessons
       WHERE flow = $1 AND step = $2 AND scope_ref = ANY($3::text[])
       ORDER BY created_at DESC, id LIMIT $4`,
      [query.flow, query.step, query.scopeRefs, query.limit ?? 20],
    )
    return rows.map(lessonFromRow)
  }

  async listLessonsOfScopes(query: LessonScopeQuery): Promise<Lesson[]> {
    if (query.scopeRefs.length === 0) return []
    const { rows } = await this.pool.query<LessonRow>(
      `SELECT * FROM flow_lessons WHERE flow = $1 AND scope_ref = ANY($2::text[])
       ORDER BY created_at DESC, id LIMIT $3`,
      [query.flow, query.scopeRefs, query.limit ?? 50],
    )
    return rows.map(lessonFromRow)
  }
}

export type LessonScopeQuery = { flow: string; scopeRefs: string[]; limit?: number }

const approvalFromRow = (row: ApprovalRow): Approval => ({
  id: row.id,
  flow: row.flow,
  point: row.point,
  subjectRef: row.subject_ref,
  decision: row.decision,
  reason: row.reason,
  decidedBy: row.decided_by,
  decidedAt: row.decided_at.toISOString(),
})

const lessonFromRow = (row: LessonRow): Lesson => ({
  id: row.id,
  flow: row.flow,
  step: row.step,
  scopeRef: row.scope_ref,
  kind: row.kind,
  lesson: row.lesson,
  authorId: row.author_id,
  createdAt: row.created_at.toISOString(),
})
