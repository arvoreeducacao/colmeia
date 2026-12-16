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

  async record(entry: Omit<AgentAction, 'id' | 'occurredAt'>): Promise<AgentAction> {
    const { rows } = await this.pool.query<ActionRow>(
      `INSERT INTO agent_actions (id, agent, action, subject_ref, input, output, error)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [
        randomUUID(),
        entry.agent,
        entry.action,
        entry.subjectRef,
        JSON.stringify(entry.input ?? null),
        entry.output === undefined ? null : JSON.stringify(entry.output),
        entry.error,
      ],
    )
    return actionFromRow(rows[0] as ActionRow)
  }

  async list(subjectRef: string): Promise<AgentAction[]> {
    const { rows } = await this.pool.query<ActionRow>(
      'SELECT * FROM agent_actions WHERE subject_ref = $1 ORDER BY occurred_at, id',
      [subjectRef],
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
