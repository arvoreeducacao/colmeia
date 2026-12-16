import { z } from 'zod'
import type { Viewer } from '../core/types.js'
import type { ToolContext, ToolDefinition, ToolOutcome } from './tools.js'

export const protocolVersions = ['2025-11-25', '2025-06-18', '2025-03-26'] as const

export const serverInstructions =
  'Colmeia is the people operations system of the company. Every call acts as the signed-in person, with exactly the roles and access they have on the web: data they cannot see is refused, and each read of a protected field is written to the read audit. Careers pages are Mustache HTML and CSS: call get_careers_page_format before writing one.'

type JsonRpcId = string | number

type JsonRpcResponse =
  | { jsonrpc: '2.0'; id: JsonRpcId | null; result: unknown }
  | { jsonrpc: '2.0'; id: JsonRpcId | null; error: { code: number; message: string; data?: unknown } }

const requestSchema = z.object({
  jsonrpc: z.literal('2.0'),
  id: z.union([z.string(), z.number()]).optional(),
  method: z.string().min(1),
  params: z.record(z.string(), z.unknown()).optional(),
})

const callSchema = z.object({
  name: z.string().min(1),
  arguments: z.record(z.string(), z.unknown()).optional(),
})

const errorOf = (id: JsonRpcId | null, code: number, message: string): JsonRpcResponse => ({
  jsonrpc: '2.0',
  id,
  error: { code, message },
})

export type McpSession = {
  tools: readonly ToolDefinition[]
  context: (viewer: Viewer) => ToolContext
  log?: (line: string) => void
}

export function toolListing(tools: readonly ToolDefinition[]) {
  return tools.map((tool) => {
    const { $schema: _schema, ...inputSchema } = z.toJSONSchema(tool.input, { io: 'input' }) as Record<
      string,
      unknown
    >
    return {
      name: tool.name,
      title: tool.title,
      description: tool.description,
      inputSchema,
      annotations: {
        title: tool.title,
        readOnlyHint: tool.readOnly,
        destructiveHint: tool.destructive ?? false,
        idempotentHint: tool.readOnly,
        openWorldHint: false,
      },
    }
  })
}

function negotiate(requested: unknown): string {
  return protocolVersions.find((version) => version === requested) ?? protocolVersions[0]
}

async function callTool(session: McpSession, viewer: Viewer, params: unknown) {
  const call = callSchema.safeParse(params)
  if (!call.success) return { error: { code: -32602, message: 'invalid tool call' } }
  const tool = session.tools.find((candidate) => candidate.name === call.data.name)
  if (!tool) return { error: { code: -32602, message: `unknown tool: ${call.data.name}` } }
  const input = tool.input.safeParse(call.data.arguments ?? {})
  if (!input.success) {
    const issues = input.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message }))
    return { result: toolText({ error: 'invalid_arguments', issues }, true) }
  }
  let outcome: ToolOutcome
  try {
    outcome = await tool.run(session.context(viewer), input.data)
  } catch (error) {
    session.log?.(`mcp tool ${tool.name} failed: ${error instanceof Error ? error.name : 'unknown error'}`)
    outcome = { ok: false, error: 'internal_error' }
  }
  session.log?.(`mcp tool ${tool.name} by ${viewer.personId}: ${outcome.ok ? 'ok' : outcome.error}`)
  return {
    result: outcome.ok
      ? toolText(outcome.data, false)
      : toolText(
          { error: outcome.error, ...(outcome.detail === undefined ? {} : { detail: outcome.detail }) },
          true,
        ),
  }
}

function toolText(value: unknown, isError: boolean) {
  return {
    content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }],
    isError,
  }
}

async function answer(
  session: McpSession,
  viewer: Viewer,
  message: unknown,
): Promise<JsonRpcResponse | null> {
  const parsed = requestSchema.safeParse(message)
  if (!parsed.success) {
    const id = (message as { id?: unknown } | null)?.id
    const isResponse =
      message !== null && typeof message === 'object' && ('result' in message || 'error' in message)
    if (isResponse) return null
    return errorOf(typeof id === 'string' || typeof id === 'number' ? id : null, -32600, 'invalid request')
  }
  const { id, method, params } = parsed.data
  if (id === undefined) return null
  switch (method) {
    case 'initialize':
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: negotiate(params?.protocolVersion),
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: 'colmeia', title: 'Colmeia', version: '0.1.0' },
          instructions: serverInstructions,
        },
      }
    case 'ping':
      return { jsonrpc: '2.0', id, result: {} }
    case 'tools/list':
      return { jsonrpc: '2.0', id, result: { tools: toolListing(session.tools) } }
    case 'tools/call': {
      const outcome = await callTool(session, viewer, params)
      return 'error' in outcome && outcome.error
        ? errorOf(id, outcome.error.code, outcome.error.message)
        : { jsonrpc: '2.0', id, result: outcome.result }
    }
    default:
      return errorOf(id, -32601, `method not found: ${method}`)
  }
}

export async function handleMessages(
  session: McpSession,
  viewer: Viewer,
  body: unknown,
): Promise<JsonRpcResponse | JsonRpcResponse[] | null> {
  if (Array.isArray(body)) {
    if (body.length === 0) return errorOf(null, -32600, 'invalid request')
    const answers = await Promise.all(body.map((message) => answer(session, viewer, message)))
    const present = answers.filter((item): item is JsonRpcResponse => item !== null)
    return present.length > 0 ? present : null
  }
  return answer(session, viewer, body)
}

export const parseError = errorOf(null, -32700, 'parse error')
