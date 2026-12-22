import { isRedirect, logRefusal, type RefusalLog } from './refusals.js'
import { AGENT_PORT } from './sandbox.js'
import type { InstallableSetup } from './setup.js'

const MB = 1024 * 1024
export const replyLimits = {
  exec: 4 * MB,
  files: 16 * MB,
  file: 2 * MB,
  rawFile: 26 * MB,
  browser: 8 * MB,
  terminals: 256 * 1024,
  recording: 32 * MB,
  workspace: 512 * MB,
  snapshot: 24 * MB,
}

export type ExecResult = { exitCode: number; output: string; timedOut: boolean }
export type SandboxFile = { path: string; content: string; encoding?: 'base64' }
export type WorkspaceEntry = { path: string; size: number; mtime?: number }
export type FileBytes = { bytes: Uint8Array | null; size: number; mtime: number }
export type TerminalMode = 'watch' | 'launch'
export type TerminalActivity = { agent: string; lastOutputAt: number | null }
export type BrowserShot = { url: string; title: string; image: string }

export class AgentError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

export type AgentClient = {
  health(): Promise<boolean>
  writeFiles(files: SandboxFile[], clear?: boolean): Promise<void>
  installSetup(setup: InstallableSetup): Promise<void>
  exec(command: string, timeoutMs: number): Promise<ExecResult>
  files(): Promise<WorkspaceEntry[]>
  readFile(path: string, raw?: boolean): Promise<FileBytes | null>
  writeFile(path: string, content: string): Promise<void>
  exportWorkspace(): Promise<ReadableStream<Uint8Array>>
  importWorkspace(tarball: ReadableStream<Uint8Array>): Promise<void>
  snapshot(): Promise<Uint8Array | null>
  restore(snapshot: Uint8Array): Promise<void>
  browser(): Promise<BrowserShot | null>
  terminals(): Promise<TerminalActivity[]>
  endTerminal(agent: string): Promise<void>
  recording(agent?: string): Promise<string | null>
  terminalUrl(mode?: TerminalMode, agent?: string): string
  browserUrl(mode?: 'watch'): string
  token: string
}

export function capped(
  body: ReadableStream<Uint8Array>,
  limit: number,
  onExceeded?: () => void,
): ReadableStream<Uint8Array> {
  let size = 0
  return body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        size += chunk.byteLength
        if (size <= limit) return controller.enqueue(chunk)
        onExceeded?.()
        controller.error(new AgentError(502, 'sandbox agent sent too much'))
      },
    }),
  )
}

export type AgentFactory = (host: string, token: string, scope?: string) => AgentClient

export function createAgentClient(
  host: string,
  token: string,
  fetcher: typeof fetch = fetch,
  limits: typeof replyLimits = replyLimits,
  scope = 'unknown',
  refused: RefusalLog = logRefusal,
): AgentClient {
  const address = host.includes(':') ? host : `${host}:${AGENT_PORT}`
  const base = `http://${address}`
  const call = async (path: string, init: RequestInit & { timeoutMs?: number } = {}) => {
    const { timeoutMs = 30_000, ...rest } = init
    const response = await fetcher(`${base}${path}`, {
      ...rest,
      redirect: 'manual',
      headers: { authorization: `Bearer ${token}`, ...(rest.headers ?? {}) },
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (isRedirect(response.status)) refused({ kind: 'redirect', step: path.replace(/\?.*$/, ''), scope })
    return response
  }
  const limited = (body: ReadableStream<Uint8Array>, kind: keyof typeof replyLimits) =>
    capped(body, limits[kind], () => refused({ kind: 'too_large', step: kind, scope }))
  const cappedReply = (response: Response, kind: keyof typeof replyLimits) =>
    new Response(response.body ? limited(response.body, kind) : null)
  const ok = async (response: Response, what: string) => {
    if (!response.ok)
      throw new AgentError(response.status, `sandbox agent ${what} failed with ${response.status}`)
    return response
  }
  return {
    token,
    async health() {
      try {
        return (await call('/health', { timeoutMs: 3_000 })).ok
      } catch {
        return false
      }
    },
    async writeFiles(files, clear = false) {
      await ok(
        await call('/files', { method: 'POST', body: JSON.stringify({ files, clear }), timeoutMs: 60_000 }),
        'write files',
      )
    },
    async installSetup(setup) {
      await ok(
        await call('/setup', { method: 'PUT', body: JSON.stringify(setup), timeoutMs: 60_000 }),
        'install setup',
      )
    },
    async exec(command, timeoutMs) {
      const response = await ok(
        await call('/exec', {
          method: 'POST',
          body: JSON.stringify({ command, timeoutMs }),
          timeoutMs: timeoutMs + 15_000,
        }),
        'exec',
      )
      return (await cappedReply(response, 'exec').json()) as ExecResult
    },
    async files() {
      const response = await ok(await call('/files'), 'list files')
      return ((await cappedReply(response, 'files').json()) as { files: WorkspaceEntry[] }).files
    },
    async readFile(path, raw = false) {
      const response = await call(`/file?path=${encodeURIComponent(path)}${raw ? '&raw=1' : ''}`)
      if (response.status === 404) return null
      const meta = {
        size: Number(response.headers.get('x-file-size') ?? 0),
        mtime: Number(response.headers.get('x-file-mtime') ?? 0),
      }
      if (response.status === 413) return { ...meta, bytes: null }
      await ok(response, 'read file')
      const reply = cappedReply(response, raw ? 'rawFile' : 'file')
      return { ...meta, bytes: new Uint8Array(await reply.arrayBuffer()) }
    },
    async writeFile(path, content) {
      await ok(
        await call(`/file?path=${encodeURIComponent(path)}`, { method: 'PUT', body: content }),
        'write file',
      )
    },
    async exportWorkspace() {
      const response = await ok(await call('/workspace', { timeoutMs: 10 * 60_000 }), 'export workspace')
      if (!response.body) throw new AgentError(502, 'sandbox agent sent no workspace')
      return limited(response.body, 'workspace')
    },
    async importWorkspace(tarball) {
      await ok(
        await call('/workspace?clear=1', {
          method: 'PUT',
          body: tarball,
          duplex: 'half',
          timeoutMs: 10 * 60_000,
        } as RequestInit & { timeoutMs: number }),
        'import workspace',
      )
    },
    async snapshot() {
      const response = await call('/snapshot', { timeoutMs: 20_000 })
      if (response.status === 404) return null
      await ok(response, 'snapshot')
      return new Uint8Array(await cappedReply(response, 'snapshot').arrayBuffer())
    },
    async restore(snapshot) {
      await ok(
        await call('/snapshot', { method: 'PUT', body: Buffer.from(snapshot), timeoutMs: 60_000 }),
        'restore',
      )
    },
    async browser() {
      const response = await call('/browser', { timeoutMs: 10_000 })
      if (response.status === 404) return null
      await ok(response, 'browser')
      const shot = (await cappedReply(response, 'browser').json()) as BrowserShot
      return { url: String(shot.url), title: String(shot.title), image: String(shot.image) }
    },
    async terminals() {
      const response = await call('/terminals', { timeoutMs: 10_000 })
      if (response.status === 404) return []
      await ok(response, 'terminals')
      return ((await cappedReply(response, 'terminals').json()) as { terminals: TerminalActivity[] })
        .terminals
    },
    async endTerminal(agent) {
      await ok(
        await call(`/terminal?agent=${agent}`, { method: 'DELETE', timeoutMs: 10_000 }),
        'end terminal',
      )
    },
    async recording(agent = 'main') {
      const response = await call(`/recording?agent=${agent}`, { timeoutMs: 60_000 })
      if (response.status === 404) return null
      await ok(response, 'recording')
      return (await cappedReply(response, 'recording').text()) || null
    },
    terminalUrl(mode, agent = 'main') {
      const query = new URLSearchParams({ ...(mode ? { mode } : {}), ...(agent === 'main' ? {} : { agent }) })
      return `ws://${address}/terminal${query.size ? `?${query}` : ''}`
    },
    browserUrl(mode) {
      return `ws://${address}/browser/live${mode ? `?mode=${mode}` : ''}`
    },
  }
}
