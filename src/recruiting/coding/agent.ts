import { AGENT_PORT } from './sandbox.js'

export type ExecResult = { exitCode: number; output: string; timedOut: boolean }
export type SandboxFile = { path: string; content: string }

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
  exec(command: string, timeoutMs: number): Promise<ExecResult>
  files(): Promise<{ path: string; size: number }[]>
  readFile(path: string): Promise<string | null>
  writeFile(path: string, content: string): Promise<void>
  exportWorkspace(): Promise<ReadableStream<Uint8Array>>
  importWorkspace(tarball: ReadableStream<Uint8Array>): Promise<void>
  terminalUrl(): string
  token: string
}

export type AgentFactory = (host: string, token: string) => AgentClient

export function createAgentClient(host: string, token: string, fetcher: typeof fetch = fetch): AgentClient {
  const address = host.includes(':') ? host : `${host}:${AGENT_PORT}`
  const base = `http://${address}`
  const call = async (path: string, init: RequestInit & { timeoutMs?: number } = {}) => {
    const { timeoutMs = 30_000, ...rest } = init
    const response = await fetcher(`${base}${path}`, {
      ...rest,
      headers: { authorization: `Bearer ${token}`, ...(rest.headers ?? {}) },
      signal: AbortSignal.timeout(timeoutMs),
    })
    return response
  }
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
    async exec(command, timeoutMs) {
      const response = await ok(
        await call('/exec', {
          method: 'POST',
          body: JSON.stringify({ command, timeoutMs }),
          timeoutMs: timeoutMs + 15_000,
        }),
        'exec',
      )
      return (await response.json()) as ExecResult
    },
    async files() {
      const response = await ok(await call('/files'), 'list files')
      return ((await response.json()) as { files: { path: string; size: number }[] }).files
    },
    async readFile(path) {
      const response = await call(`/file?path=${encodeURIComponent(path)}`)
      if (response.status === 404) return null
      await ok(response, 'read file')
      return response.text()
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
      return response.body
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
    terminalUrl() {
      return `ws://${address}/terminal`
    },
  }
}
