import { randomUUID } from 'node:crypto'
import type pg from 'pg'
import type { Pool } from '../db/pool.js'
import {
  type FlowApprover,
  type FlowKind,
  type FlowOwner,
  type FlowPlan,
  type FlowRequest,
  type FlowStep,
  type FlowStepDefinition,
  flowStepSchema,
  type RequestSource,
  type RequestStatus,
  type StepStatus,
} from './model.js'

type RequestRow = {
  id: string
  kind: FlowKind
  template_id: string | null
  template_version: number | null
  subject_ref: string
  person_id: string | null
  title: string
  request_text: string
  requested_by: string | null
  source: RequestSource
  status: RequestStatus
  plan: FlowPlan | null
  anchor_date: string | null
  card_id: string | null
  error: string | null
  created_at: Date
  updated_at: Date
  closed_at: Date | null
}

type StepRow = {
  id: string
  request_id: string
  position: number
  key: string
  definition: unknown
  owner: FlowOwner
  approval: FlowApprover | null
  assignee_id: string | null
  status: StepStatus
  due_date: string | null
  runs_on: string | null
  wake_at: Date | null
  note: string | null
  feedback: string | null
  output: unknown
  attempts: number
  started_at: Date | null
  finished_at: Date | null
}

const requestFromRow = (row: RequestRow): FlowRequest => ({
  id: row.id,
  kind: row.kind,
  templateId: row.template_id,
  templateVersion: row.template_version,
  subjectRef: row.subject_ref,
  personId: row.person_id,
  title: row.title,
  requestText: row.request_text,
  requestedBy: row.requested_by,
  source: row.source,
  status: row.status,
  plan: row.plan,
  anchorDate: row.anchor_date,
  cardId: row.card_id,
  error: row.error,
  createdAt: row.created_at.toISOString(),
  updatedAt: row.updated_at.toISOString(),
  closedAt: row.closed_at?.toISOString() ?? null,
})

const stepFromRow = (row: StepRow): FlowStep => ({
  id: row.id,
  requestId: row.request_id,
  position: row.position,
  key: row.key,
  definition: flowStepSchema.parse(row.definition),
  owner: row.owner,
  approval: row.approval,
  assigneeId: row.assignee_id,
  status: row.status,
  dueDate: row.due_date,
  runsOn: row.runs_on,
  wakeAt: row.wake_at?.toISOString() ?? null,
  note: row.note,
  feedback: row.feedback,
  output: row.output,
  attempts: row.attempts,
  startedAt: row.started_at?.toISOString() ?? null,
  finishedAt: row.finished_at?.toISOString() ?? null,
})

export type NewRequest = {
  kind: FlowKind
  subjectRef: string
  personId: string | null
  title: string
  requestText: string
  requestedBy: string | null
  source: RequestSource
  anchorDate: string | null
}

export type PlannedStep = {
  definition: FlowStepDefinition
  assigneeId: string | null
  status: 'pending' | 'skipped' | 'done'
  dueDate: string | null
  runsOn: string | null
  note: string | null
}

export type RequestPatch = Partial<
  Pick<
    FlowRequest,
    | 'status'
    | 'plan'
    | 'anchorDate'
    | 'cardId'
    | 'error'
    | 'personId'
    | 'title'
    | 'templateId'
    | 'templateVersion'
  >
> & { closed?: boolean }

export type StepPatch = Partial<
  Pick<
    FlowStep,
    'status' | 'note' | 'feedback' | 'output' | 'wakeAt' | 'assigneeId' | 'dueDate' | 'runsOn' | 'approval'
  >
> & { finished?: boolean }

const requestColumns: Record<keyof Omit<RequestPatch, 'closed'>, string> = {
  status: 'status',
  plan: 'plan',
  anchorDate: 'anchor_date',
  cardId: 'card_id',
  error: 'error',
  personId: 'person_id',
  title: 'title',
  templateId: 'template_id',
  templateVersion: 'template_version',
}

const stepColumns: Record<keyof Omit<StepPatch, 'finished'>, string> = {
  status: 'status',
  note: 'note',
  feedback: 'feedback',
  output: 'output',
  wakeAt: 'wake_at',
  assigneeId: 'assignee_id',
  dueDate: 'due_date',
  runsOn: 'runs_on',
  approval: 'approval',
}

const jsonColumns = new Set(['plan', 'output'])

function assignments<P extends object>(
  patch: P,
  columns: Record<string, string>,
  start: number,
): { sql: string[]; values: unknown[] } {
  const sql: string[] = []
  const values: unknown[] = []
  for (const [key, column] of Object.entries(columns)) {
    if (!(key in patch)) continue
    const value = (patch as Record<string, unknown>)[key]
    values.push(
      jsonColumns.has(column) && value !== null && value !== undefined ? JSON.stringify(value) : value,
    )
    sql.push(`${column} = $${start + values.length}`)
  }
  return { sql, values }
}

export class FlowRequestStore {
  constructor(private readonly pool: Pool) {}

  async create(input: NewRequest): Promise<{ request: FlowRequest; created: boolean }> {
    const { rows } = await this.pool.query<RequestRow>(
      `INSERT INTO flow_requests (id, kind, subject_ref, person_id, title, request_text, requested_by, source, status, anchor_date)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'planning', $9)
       ON CONFLICT (kind, subject_ref) WHERE closed_at IS NULL DO NOTHING
       RETURNING *`,
      [
        randomUUID(),
        input.kind,
        input.subjectRef,
        input.personId,
        input.title,
        input.requestText,
        input.requestedBy,
        input.source,
        input.anchorDate,
      ],
    )
    if (rows[0]) return { request: requestFromRow(rows[0]), created: true }
    return { request: (await this.findOpen(input.kind, input.subjectRef)) as FlowRequest, created: false }
  }

  async get(id: string): Promise<FlowRequest | undefined> {
    const { rows } = await this.pool.query<RequestRow>('SELECT * FROM flow_requests WHERE id = $1', [id])
    return rows[0] ? requestFromRow(rows[0]) : undefined
  }

  async findOpen(kind: FlowKind, subjectRef: string): Promise<FlowRequest | undefined> {
    const { rows } = await this.pool.query<RequestRow>(
      'SELECT * FROM flow_requests WHERE kind = $1 AND subject_ref = $2 AND closed_at IS NULL',
      [kind, subjectRef],
    )
    return rows[0] ? requestFromRow(rows[0]) : undefined
  }

  async list(filter: { kind?: FlowKind; open?: boolean; limit?: number } = {}): Promise<FlowRequest[]> {
    const { rows } = await this.pool.query<RequestRow>(
      `SELECT * FROM flow_requests
       WHERE ($1::text IS NULL OR kind = $1)
         AND ($2::boolean IS NULL OR (closed_at IS NULL) = $2)
       ORDER BY created_at DESC, id LIMIT $3`,
      [filter.kind ?? null, filter.open ?? null, filter.limit ?? 200],
    )
    return rows.map(requestFromRow)
  }

  async ofPerson(kind: FlowKind, personId: string): Promise<FlowRequest[]> {
    const { rows } = await this.pool.query<RequestRow>(
      'SELECT * FROM flow_requests WHERE kind = $1 AND person_id = $2 ORDER BY created_at DESC, id',
      [kind, personId],
    )
    return rows.map(requestFromRow)
  }

  async countOpenMentions(kinds: readonly FlowKind[], ids: readonly string[]): Promise<number> {
    const { rows } = await this.pool.query<{ count: number }>(
      `SELECT count(DISTINCT r.id)::int AS count FROM flow_requests r JOIN flow_steps s ON s.request_id = r.id
       WHERE r.closed_at IS NULL AND r.kind = ANY($1::text[]) AND s.output::text ILIKE ANY($2::text[])`,
      [kinds, ids.map((id) => `%${id}%`)],
    )
    return rows[0]?.count ?? 0
  }

  async listRunning(): Promise<FlowRequest[]> {
    const { rows } = await this.pool.query<RequestRow>(
      "SELECT * FROM flow_requests WHERE status = 'running' ORDER BY updated_at, id",
    )
    return rows.map(requestFromRow)
  }

  async update(id: string, patch: RequestPatch): Promise<FlowRequest> {
    const { sql, values } = assignments(patch, requestColumns, 1)
    if (patch.closed !== undefined) sql.push(patch.closed ? 'closed_at = now()' : 'closed_at = NULL')
    const { rows } = await this.pool.query<RequestRow>(
      `UPDATE flow_requests SET ${[...sql, 'updated_at = now()'].join(', ')} WHERE id = $1 RETURNING *`,
      [id, ...values],
    )
    return requestFromRow(rows[0] as RequestRow)
  }

  async steps(requestId: string): Promise<FlowStep[]> {
    const { rows } = await this.pool.query<StepRow>(
      'SELECT * FROM flow_steps WHERE request_id = $1 ORDER BY position',
      [requestId],
    )
    return rows.map(stepFromRow)
  }

  async stepsOf(requestIds: readonly string[]): Promise<Map<string, FlowStep[]>> {
    const byRequest = new Map<string, FlowStep[]>(requestIds.map((id) => [id, []]))
    if (requestIds.length === 0) return byRequest
    const { rows } = await this.pool.query<StepRow>(
      'SELECT * FROM flow_steps WHERE request_id = ANY($1::uuid[]) ORDER BY request_id, position',
      [requestIds],
    )
    for (const row of rows) byRequest.get(row.request_id)?.push(stepFromRow(row))
    return byRequest
  }

  async stepsWithAction(
    kind: FlowKind,
    action: string,
    personIds: readonly string[],
  ): Promise<Map<string, { requestId: string; status: StepStatus }>> {
    if (personIds.length === 0) return new Map()
    const { rows } = await this.pool.query<{ person_id: string; request_id: string; status: StepStatus }>(
      `SELECT DISTINCT ON (r.person_id) r.person_id, s.request_id, s.status
       FROM flow_requests r JOIN flow_steps s ON s.request_id = r.id
       WHERE r.kind = $1 AND s.definition->>'action' = $2 AND r.person_id = ANY($3::uuid[])
         AND r.status <> 'cancelled'
       ORDER BY r.person_id, r.created_at DESC, r.id`,
      [kind, action, personIds],
    )
    return new Map(rows.map((row) => [row.person_id, { requestId: row.request_id, status: row.status }]))
  }

  async replaceSteps(requestId: string, steps: readonly PlannedStep[]): Promise<FlowStep[]> {
    const client = await this.pool.connect()
    try {
      await client.query('BEGIN')
      await client.query('DELETE FROM flow_steps WHERE request_id = $1', [requestId])
      for (const [position, step] of steps.entries()) await insertStep(client, requestId, position, step)
      await client.query('COMMIT')
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }
    return this.steps(requestId)
  }

  async updateStep(id: string, patch: StepPatch): Promise<FlowStep> {
    const { sql, values } = assignments(patch, stepColumns, 1)
    if (patch.finished !== undefined) sql.push(patch.finished ? 'finished_at = now()' : 'finished_at = NULL')
    const { rows } = await this.pool.query<StepRow>(
      `UPDATE flow_steps SET ${[...sql, 'updated_at = now()'].join(', ')} WHERE id = $1 RETURNING *`,
      [id, ...values],
    )
    return stepFromRow(rows[0] as StepRow)
  }

  async claimStep(id: string, from: readonly StepStatus[]): Promise<FlowStep | undefined> {
    const { rows } = await this.pool.query<StepRow>(
      `UPDATE flow_steps SET status = 'running', attempts = attempts + 1, wake_at = NULL,
         started_at = coalesce(started_at, now()), updated_at = now()
       WHERE id = $1 AND status = ANY($2::text[]) RETURNING *`,
      [id, from],
    )
    return rows[0] ? stepFromRow(rows[0]) : undefined
  }

  async dueWaiting(now: Date): Promise<FlowStep[]> {
    const { rows } = await this.pool.query<StepRow>(
      `SELECT s.* FROM flow_steps s JOIN flow_requests r ON r.id = s.request_id
       WHERE s.status = 'waiting' AND s.wake_at IS NOT NULL AND s.wake_at <= $1 AND r.status = 'running'
       ORDER BY s.wake_at, s.id`,
      [now],
    )
    return rows.map(stepFromRow)
  }
}

async function insertStep(client: pg.PoolClient, requestId: string, position: number, step: PlannedStep) {
  await client.query(
    `INSERT INTO flow_steps (id, request_id, position, key, definition, owner, approval, assignee_id, status,
       due_date, runs_on, note, finished_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
    [
      randomUUID(),
      requestId,
      position,
      step.definition.key,
      JSON.stringify(step.definition),
      step.definition.owner,
      step.definition.approval,
      step.assigneeId,
      step.status,
      step.dueDate,
      step.runsOn,
      step.note,
      step.status === 'pending' ? null : new Date(),
    ],
  )
}
