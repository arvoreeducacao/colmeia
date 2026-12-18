import { randomUUID } from 'node:crypto'
import type { Pool } from '../../db/pool.js'
import type { Assessment, OpeningDraft } from '../types.js'
import {
  type WritingAssessment,
  type WritingAssessmentInput,
  type WritingAssessmentStatus,
  type WritingCheckReport,
  writingCheckReportSchema,
} from './types.js'

type Row = {
  id: string
  title: string
  case_text: string
  rubric: string[]
  time_limit_minutes: number
  max_chars: number
  check_report: unknown
  status: WritingAssessmentStatus
  created_by: string | null
  created_at: Date
  updated_at: Date
}

const fromRow = (row: Row): WritingAssessment => {
  const report = writingCheckReportSchema.safeParse(row.check_report)
  return {
    id: row.id,
    title: row.title,
    case: row.case_text,
    rubric: row.rubric,
    timeLimitMinutes: row.time_limit_minutes,
    maxChars: row.max_chars,
    checkReport: report.success ? report.data : null,
    status: row.status,
    createdBy: row.created_by,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  }
}

export class WritingAssessmentStore {
  constructor(private readonly pool: Pool) {}

  async list(status?: WritingAssessmentStatus): Promise<WritingAssessment[]> {
    const { rows } = await this.pool.query<Row>(
      'SELECT * FROM recruiting_writing_assessments WHERE ($1::text IS NULL OR status = $1) ORDER BY created_at DESC, id',
      [status ?? null],
    )
    return rows.map(fromRow)
  }

  async get(id: string): Promise<WritingAssessment | null> {
    const { rows } = await this.pool.query<Row>(
      'SELECT * FROM recruiting_writing_assessments WHERE id = $1',
      [id],
    )
    return rows[0] ? fromRow(rows[0]) : null
  }

  async create(input: WritingAssessmentInput, createdBy: string): Promise<WritingAssessment> {
    const { rows } = await this.pool.query<Row>(
      `INSERT INTO recruiting_writing_assessments
        (id, title, case_text, rubric, time_limit_minutes, max_chars, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [
        randomUUID(),
        input.title,
        input.case,
        JSON.stringify(input.rubric),
        input.timeLimitMinutes,
        input.maxChars,
        createdBy,
      ],
    )
    return fromRow(rows[0] as Row)
  }

  async update(id: string, input: WritingAssessmentInput): Promise<WritingAssessment | null> {
    const { rows } = await this.pool.query<Row>(
      `UPDATE recruiting_writing_assessments
       SET title = $2, case_text = $3, rubric = $4, time_limit_minutes = $5, max_chars = $6, updated_at = now()
       WHERE id = $1 RETURNING *`,
      [id, input.title, input.case, JSON.stringify(input.rubric), input.timeLimitMinutes, input.maxChars],
    )
    return rows[0] ? fromRow(rows[0]) : null
  }

  async setStatus(id: string, status: WritingAssessmentStatus): Promise<void> {
    await this.pool.query(
      'UPDATE recruiting_writing_assessments SET status = $2, updated_at = now() WHERE id = $1',
      [id, status],
    )
  }

  async setCheckReport(id: string, report: WritingCheckReport): Promise<void> {
    await this.pool.query('UPDATE recruiting_writing_assessments SET check_report = $2 WHERE id = $1', [
      id,
      JSON.stringify(report),
    ])
  }

  async usage(): Promise<Map<string, { openingId: string; title: string; status: string }[]>> {
    const { rows } = await this.pool.query<{
      id: string
      writing_assessment_id: string
      title: string
      status: string
    }>(
      `SELECT id, writing_assessment_id, title, status FROM recruiting_openings
       WHERE writing_assessment_id IS NOT NULL ORDER BY created_at, id`,
    )
    const usage = new Map<string, { openingId: string; title: string; status: string }[]>()
    for (const row of rows) {
      const list = usage.get(row.writing_assessment_id) ?? []
      list.push({ openingId: row.id, title: row.title, status: row.status })
      usage.set(row.writing_assessment_id, list)
    }
    return usage
  }

  async agentAssessment(openingId: string): Promise<Assessment | null> {
    const { rows } = await this.pool.query<{ agent_assessment: Assessment | null }>(
      'SELECT agent_assessment FROM recruiting_openings WHERE id = $1',
      [openingId],
    )
    return rows[0]?.agent_assessment ?? null
  }

  async applyToOpening(
    openingId: string,
    change: { draft: OpeningDraft; writingAssessmentId: string | null; agentAssessment: Assessment | null },
  ): Promise<void> {
    await this.pool.query(
      `UPDATE recruiting_openings
       SET draft = $2, writing_assessment_id = $3, agent_assessment = $4, updated_at = now()
       WHERE id = $1`,
      [
        openingId,
        JSON.stringify(change.draft),
        change.writingAssessmentId,
        change.agentAssessment === null ? null : JSON.stringify(change.agentAssessment),
      ],
    )
  }

  async stats(openingIds: string[], since: Date): Promise<{ taken: number; averageScore: number | null }> {
    const { rows } = await this.pool.query<{ taken: string; average: string | null }>(
      `SELECT count(*) FILTER (WHERE created_at >= $2) AS taken, avg(score) AS average
       FROM recruiting_applications WHERE opening_id = ANY($1)`,
      [openingIds, since],
    )
    const row = rows[0]
    return {
      taken: Number(row?.taken ?? 0),
      averageScore: row?.average == null ? null : Math.round(Number(row.average) * 10) / 10,
    }
  }
}
