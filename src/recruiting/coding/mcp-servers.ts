import { z } from 'zod'
import { SetupError } from './setup-errors.js'

export const MCP_LIMITS = { servers: 10, jsonBytes: 64 * 1024, args: 40, argLength: 1_000 } as const

export const mcpNameSchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/)

export const mcpServerSchema = z.object({
  name: mcpNameSchema,
  kind: z.literal('package'),
  command: z.enum(['npx', 'uvx']),
  args: z.array(z.string()),
})
export type McpServer = z.infer<typeof mcpServerSchema>

export type McpServerView = { name: string; detail: string }

const RESERVED = new Set(['playwright'])
const SECRET_FLAG = /^--?[\w-]*(?:key|token|secret|password|passwd|credential|auth)[\w-]*(?:=|$)/i
const SECRET_PAIR = /^[\w-]*(?:key|token|secret|password|passwd|credential)[\w-]*=/i
const URL_LOGIN = /:\/\/[^/\s@]*@/

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const printable = (text: string) => text.replace(/\p{Cc}/gu, '?').slice(0, 64)

const hasControl = (text: string) => /\p{Cc}/u.test(text)

const carriesSecret = (arg: string) => SECRET_FLAG.test(arg) || SECRET_PAIR.test(arg) || URL_LOGIN.test(arg)

function packageServer(name: string, config: Record<string, unknown>): McpServer {
  const { command, args = [], env = {} } = config
  if (command !== 'npx' && command !== 'uvx') throw new SetupError('mcp_command', name)
  if (!Array.isArray(args) || !args.every((arg) => typeof arg === 'string'))
    throw new SetupError('mcp_command', name)
  if (
    args.length > MCP_LIMITS.args ||
    args.some((arg) => arg.length > MCP_LIMITS.argLength || hasControl(arg))
  )
    throw new SetupError('mcp_command', name)
  if (!args.some((arg) => arg && !arg.startsWith('-'))) throw new SetupError('mcp_no_package', name)
  if ((isRecord(env) && Object.keys(env).length > 0) || !isRecord(env) || args.some(carriesSecret))
    throw new SetupError('mcp_secret', name)
  const quiet = command === 'uvx' || args.includes('-y') || args.includes('--yes')
  return { name, kind: 'package', command, args: quiet ? args : ['-y', ...args] }
}

function serverOf(name: string, config: unknown): McpServer {
  if (!mcpNameSchema.safeParse(name).success) throw new SetupError('mcp_bad_name', printable(name))
  if (RESERVED.has(name.toLowerCase())) throw new SetupError('mcp_reserved_name', name)
  if (!isRecord(config)) throw new SetupError('mcp_no_servers')
  if ('url' in config) throw new SetupError('mcp_remote', name)
  return packageServer(name, config)
}

export function pastedMcpServers(text: string): McpServer[] {
  if (Buffer.byteLength(text, 'utf8') > MCP_LIMITS.jsonBytes) throw new SetupError('mcp_not_json')
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new SetupError('mcp_not_json')
  }
  const root = isRecord(parsed) ? (parsed.mcpServers ?? parsed.servers ?? parsed) : null
  if (!isRecord(root) || typeof root.command === 'string' || typeof root.url === 'string')
    throw new SetupError('mcp_no_servers')
  const servers = Object.entries(root).map(([name, config]) => serverOf(name, config))
  if (!servers.length) throw new SetupError('mcp_no_servers')
  return servers
}

export const mcpServerView = (server: McpServer): McpServerView => ({
  name: server.name,
  detail: [server.command, ...server.args].join(' ').slice(0, 300),
})
