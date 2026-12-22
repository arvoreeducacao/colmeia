import { z } from 'zod'
import { SetupError } from './setup-errors.js'

export const MCP_LIMITS = {
  servers: 10,
  jsonBytes: 64 * 1024,
  args: 40,
  argLength: 1_000,
  headers: 10,
  headerBytes: 4_096,
  urlLength: 2_048,
} as const

export const mcpNameSchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/)

const packageMcpSchema = z.object({
  name: mcpNameSchema,
  kind: z.literal('package'),
  command: z.enum(['npx', 'uvx']),
  args: z.array(z.string()),
})
const remoteMcpSchema = z.object({
  name: mcpNameSchema,
  kind: z.literal('remote'),
  transport: z.enum(['http', 'sse']).default('http'),
  url: z.url(),
  headers: z.record(z.string(), z.string()),
})
export const mcpServerSchema = z.discriminatedUnion('kind', [packageMcpSchema, remoteMcpSchema])
export type McpServer = z.infer<typeof mcpServerSchema>
export type RemoteMcpServer = z.infer<typeof remoteMcpSchema>
export type InstalledMcpServer =
  z.infer<typeof packageMcpSchema> | { name: string; kind: 'relay'; transport: RemoteMcpServer['transport'] }

export type McpServerView = { name: string; kind: 'npx' | 'uvx' | 'http' | 'sse'; detail: string }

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

const HEADER_NAME = /^[A-Za-z0-9!#$%&'*+.^_`|~-]{1,128}$/
const HEADER_VALUE = /^[\t\x20-\x7e]*$/
const OWN_HEADERS = new Set([
  'accept',
  'accept-encoding',
  'connection',
  'content-encoding',
  'content-length',
  'content-type',
  'expect',
  'host',
  'keep-alive',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'user-agent',
])

function headersOf(name: string, raw: unknown): Record<string, string> {
  if (raw === undefined || raw === null) return {}
  if (!isRecord(raw)) throw new SetupError('mcp_header', name)
  const entries = Object.entries(raw)
  if (entries.length > MCP_LIMITS.headers) throw new SetupError('mcp_header', name)
  return Object.fromEntries(
    entries.map(([key, value]) => {
      const header = key.toLowerCase()
      if (
        !HEADER_NAME.test(key) ||
        OWN_HEADERS.has(header) ||
        /^(?:proxy-|mcp-)/.test(header) ||
        typeof value !== 'string' ||
        value.length > MCP_LIMITS.headerBytes ||
        !HEADER_VALUE.test(value)
      )
        throw new SetupError('mcp_header', name)
      return [header, value]
    }),
  )
}

function remoteServer(name: string, config: Record<string, unknown>): McpServer {
  const type = config.type ?? config.transport ?? 'http'
  if (type !== 'http' && type !== 'streamable-http' && type !== 'sse') throw new SetupError('mcp_kind', name)
  const raw = typeof config.url === 'string' ? config.url.trim() : ''
  if (raw.length > MCP_LIMITS.urlLength || !URL.canParse(raw)) throw new SetupError('mcp_address', name)
  const url = new URL(raw)
  if (
    url.protocol !== 'https:' ||
    url.port ||
    url.username ||
    url.password ||
    !/\.[a-z][a-z0-9-]*$/i.test(url.hostname)
  )
    throw new SetupError('mcp_address', name)
  url.hash = ''
  return {
    name,
    kind: 'remote',
    transport: type === 'sse' ? 'sse' : 'http',
    url: url.href,
    headers: headersOf(name, config.headers),
  }
}

function serverOf(name: string, config: unknown, remote: boolean): McpServer {
  if (!mcpNameSchema.safeParse(name).success) throw new SetupError('mcp_bad_name', printable(name))
  if (RESERVED.has(name.toLowerCase())) throw new SetupError('mcp_reserved_name', name)
  if (!isRecord(config)) throw new SetupError('mcp_no_servers')
  if ('url' in config) {
    if (!remote) throw new SetupError('mcp_remote', name)
    return remoteServer(name, config)
  }
  return packageServer(name, config)
}

export function pastedMcpServers(text: string, remote: boolean): McpServer[] {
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
  const servers = Object.entries(root).map(([name, config]) => serverOf(name, config, remote))
  if (!servers.length) throw new SetupError('mcp_no_servers')
  return servers
}

export const mcpServerView = (server: McpServer): McpServerView => ({
  name: server.name,
  kind: server.kind === 'remote' ? server.transport : server.command,
  detail:
    server.kind === 'remote'
      ? new URL(server.url).hostname
      : [server.command, ...server.args].join(' ').slice(0, 300),
})

export const hasRemote = (servers: McpServer[]) => servers.some((server) => server.kind === 'remote')

export const withoutKeys = (servers: McpServer[]): McpServer[] =>
  servers.map((server) =>
    server.kind === 'remote' ? { ...server, url: `${new URL(server.url).origin}/`, headers: {} } : server,
  )

export const installedServers = (servers: McpServer[], remote: boolean): InstalledMcpServer[] =>
  servers.flatMap((server): InstalledMcpServer[] => {
    if (server.kind === 'package') return [server]
    return remote ? [{ name: server.name, kind: 'relay', transport: server.transport }] : []
  })
