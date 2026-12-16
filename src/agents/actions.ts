import { randomUUID } from 'node:crypto'
import type { Pool } from '../db/pool.js'
import type { EntryListener, ModelCall, ModelGateway } from './gateway.js'

export type AgentAction = {
  id: string
  agent: string
  action: string
  subjectRef: string
  input: unknown
  output: unknown
  error: string | null
  occurredAt: string
}

export type DoneAction = Pick<AgentAction, 'agent' | 'action' | 'subjectRef' | 'occurredAt'>

type ActionRow = {
  id: string
  agent: string
  action: string
  subject_ref: string
  input: unknown
  output: unknown
  error: string | null
  occurred_at: Date
}

export class AgentActionLog {
  constructor(private readonly pool: Pool) {}

  async record(
    entry: Omit<AgentAction, 'id' | 'occurredAt'> & { occurredAt?: string },
  ): Promise<AgentAction> {
    const { rows } = await this.pool.query<ActionRow>(
      `INSERT INTO agent_actions (id, agent, action, subject_ref, input, output, error, occurred_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, COALESCE($8::timestamptz, now())) RETURNING *`,
      [
        randomUUID(),
        entry.agent,
        entry.action,
        entry.subjectRef,
        JSON.stringify(entry.input ?? null),
        entry.output === undefined ? null : JSON.stringify(entry.output),
        entry.error,
        entry.occurredAt ?? null,
      ],
    )
    return actionFromRow(rows[0] as ActionRow)
  }

  async done(agents: readonly string[], since: string, limit = 2000): Promise<DoneAction[]> {
    const { rows } = await this.pool.query<{
      agent: string
      action: string
      subject_ref: string
      occurred_at: Date
    }>(
      `SELECT agent, action, subject_ref, occurred_at FROM agent_actions
       WHERE error IS NULL AND agent = ANY($1::text[]) AND occurred_at >= $2::timestamptz
       ORDER BY occurred_at DESC LIMIT $3`,
      [[...agents], since, limit],
    )
    return rows.map((row) => ({
      agent: row.agent,
      action: row.action,
      subjectRef: row.subject_ref,
      occurredAt: row.occurred_at.toISOString(),
    }))
  }

  async list(subjectRef: string, actions?: readonly string[]): Promise<AgentAction[]> {
    const { rows } = await this.pool.query<ActionRow>(
      `SELECT * FROM agent_actions WHERE subject_ref = $1 AND ($2::text[] IS NULL OR action = ANY($2::text[]))
       ORDER BY occurred_at, id`,
      [subjectRef, actions ? [...actions] : null],
    )
    return rows.map(actionFromRow)
  }
}

const actionFromRow = (row: ActionRow): AgentAction => ({
  id: row.id,
  agent: row.agent,
  action: row.action,
  subjectRef: row.subject_ref,
  input: row.input,
  output: row.output,
  error: row.error,
  occurredAt: row.occurred_at.toISOString(),
})

export type AgentStep<T> = {
  agent: string
  action: string
  subjectRef: string
  recordedInput: unknown
  recordedOutput?: (output: T) => unknown
  call: ModelCall<T>
  onEntry?: EntryListener
}

export async function runAgentStep<T>(
  gateway: ModelGateway,
  log: AgentActionLog,
  step: AgentStep<T>,
): Promise<T> {
  const base = {
    agent: step.agent,
    action: step.action,
    subjectRef: step.subjectRef,
    input: step.recordedInput,
  }
  try {
    const output =
      step.onEntry && gateway.generateEntries
        ? await gateway.generateEntries(step.call, step.onEntry)
        : await gateway.generate(step.call)
    await log.record({
      ...base,
      output: step.recordedOutput ? step.recordedOutput(output) : output,
      error: null,
    })
    return output
  } catch (error) {
    await log.record({
      ...base,
      output: undefined,
      error: error instanceof Error ? error.message : String(error),
    })
    throw error
  }
}
