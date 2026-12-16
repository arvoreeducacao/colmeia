import type { z } from 'zod'
import type { CoreStore } from '../core/store.js'
import type { Viewer } from '../core/types.js'

export type ApiAnswer = { status: number; body: unknown }

export type ApiCall = (method: 'GET' | 'POST', path: string, body?: unknown) => Promise<ApiAnswer>

export type McpPeople = Pick<
  CoreStore,
  'getPerson' | 'listTeams' | 'listPositions' | 'directReports' | 'readField'
>

export type ToolContext = {
  viewer: Viewer
  api: ApiCall
  people: McpPeople
  baseUrl: string
}

export type ToolOutcome = { ok: true; data: unknown } | { ok: false; error: string; detail?: unknown }

export type ToolDefinition = {
  name: string
  title: string
  description: string
  input: z.ZodType<Record<string, unknown>>
  readOnly: boolean
  destructive?: boolean
  run(context: ToolContext, input: Record<string, unknown>): Promise<ToolOutcome>
}

export function defineTool<S extends z.ZodType<Record<string, unknown>>>(definition: {
  name: string
  title: string
  description: string
  input: S
  readOnly: boolean
  destructive?: boolean
  run(context: ToolContext, input: z.output<S>): Promise<ToolOutcome>
}): ToolDefinition {
  return definition as ToolDefinition
}

export function fromApi(answer: ApiAnswer): ToolOutcome {
  if (answer.status >= 200 && answer.status < 300) return { ok: true, data: answer.body }
  const body = (answer.body ?? {}) as { error?: unknown; detail?: unknown; issues?: unknown }
  const error = typeof body.error === 'string' ? body.error : `status_${answer.status}`
  const detail = body.detail ?? body.issues
  return detail === undefined ? { ok: false, error } : { ok: false, error, detail }
}

export const encode = (value: string) => encodeURIComponent(value)
