import type { IncomingMessage } from 'node:http'
import type { Duplex } from 'node:stream'
import WebSocket, { WebSocketServer } from 'ws'
import type { Viewer } from '../../core/types.js'
import type { AgentClient } from './agent.js'
import { isAgentKey, MAIN_AGENT } from './agents.js'
import { browserKeyIn } from './browser-lock.js'
import { logRefusal, type RefusalLog, refusalOfSocket } from './refusals.js'
import type { CodingService } from './service.js'
import type { CodingSession } from './store.js'

const CANDIDATE_PATH = /^\/public\/recruiting\/coding\/([A-Za-z0-9_-]{10,200})\/(terminal|browser)$/
const WATCH_PATH = /^\/api\/recruiting\/coding\/sessions\/([0-9a-f-]{36})\/(terminal|browser\/live)$/
const MAX_AGENT_MESSAGE = 8 * 1024 * 1024
const MAX_WAITING = 16 * 1024 * 1024
const LOCK_CHECK_MS = 10_000
const MAX_TIMER_MS = 2 ** 31 - 1

export type ViewerOf = (req: IncomingMessage) => Promise<Viewer | undefined>

const VIEWS = ['own', 'agent'].map((source) => JSON.stringify({ type: 'view', source }))

type Target = {
  sessionId: string
  deadlineAt: string
  url: string
  token: string
  watch: boolean
  views: boolean
  browserKey?: string | null
}

const targetOf = (
  { session, agent }: { session: CodingSession; agent: AgentClient },
  screen: string | undefined,
  watch: boolean,
  key: string,
): Target => ({
  sessionId: session.id,
  deadlineAt: session.deadlineAt,
  token: agent.token,
  watch,
  views: watch && screen !== 'terminal',
  url:
    screen === 'terminal'
      ? agent.terminalUrl(watch ? 'watch' : session.aiCutAt ? undefined : 'launch', key)
      : agent.browserUrl(watch ? 'watch' : undefined),
})

export function createTerminalRelay(
  coding: CodingService,
  baseUrl: string,
  viewerOf?: ViewerOf,
  refused: RefusalLog = logRefusal,
  lockCheckMs = LOCK_CHECK_MS,
) {
  const origin = new URL(baseUrl).origin
  const server = new WebSocketServer({ noServer: true, maxPayload: 1_000_000 })
  const refuse = (socket: Duplex, status: string) => socket.end(`HTTP/1.1 ${status}\r\n\r\n`)

  const resolve = async (
    req: IncomingMessage,
    pathname: string,
    key: string,
  ): Promise<Target | string | null> => {
    const candidate = CANDIDATE_PATH.exec(pathname)
    if (candidate) {
      try {
        const browserKey = browserKeyIn(req.headers.cookie)
        await coding.guardBrowser(candidate[1] as string, browserKey)
        const target = targetOf(await coding.running(candidate[1] as string), candidate[2], false, key)
        return { ...target, browserKey }
      } catch {
        return '404 Not Found'
      }
    }
    const watched = WATCH_PATH.exec(pathname)
    if (!watched) return null
    const viewer = viewerOf ? await viewerOf(req).catch(() => undefined) : undefined
    if (!viewer) return '401 Unauthorized'
    try {
      if (!(await coding.canWatch(viewer, watched[1] as string))) return '404 Not Found'
      return targetOf(await coding.watch(watched[1] as string), watched[2], true, key)
    } catch {
      return '404 Not Found'
    }
  }

  return async function onUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): Promise<boolean> {
    const { pathname, searchParams } = new URL(req.url ?? '/', 'http://colmeia')
    if (!CANDIDATE_PATH.test(pathname) && !WATCH_PATH.test(pathname)) return false
    if (req.headers.origin !== origin) {
      refuse(socket, '403 Forbidden')
      return true
    }
    const key = searchParams.get('agent') ?? MAIN_AGENT
    if (key !== MAIN_AGENT && !isAgentKey(key)) {
      refuse(socket, '400 Bad Request')
      return true
    }
    const target = await resolve(req, pathname, key)
    if (target === null) return false
    if (typeof target === 'string') {
      refuse(socket, target)
      return true
    }
    const upstream = new WebSocket(target.url, {
      headers: { authorization: `Bearer ${target.token}` },
      handshakeTimeout: 10_000,
      maxPayload: MAX_AGENT_MESSAGE,
    })
    upstream.on('error', (error) => {
      const kind = refusalOfSocket(error)
      if (kind) refused({ kind, step: new URL(target.url).pathname, scope: target.sessionId })
    })
    const unavailable = () => refuse(socket, '502 Bad Gateway')
    upstream.once('error', unavailable)
    upstream.once('open', () => {
      upstream.removeListener('error', unavailable)
      server.handleUpgrade(req, socket, head, (client) => {
        let timer: ReturnType<typeof setTimeout> | undefined
        let lock: ReturnType<typeof setInterval> | undefined
        let closed = false
        const close = () => {
          closed = true
          clearTimeout(timer)
          clearInterval(lock)
          if (client.readyState === WebSocket.OPEN) client.close()
          if (upstream.readyState === WebSocket.OPEN) upstream.close()
        }
        const schedule = (deadlineAt: string) => {
          const left = Math.min(MAX_TIMER_MS, Math.max(0, Date.parse(deadlineAt) - Date.now()))
          timer = setTimeout(async () => {
            const next = await coding.deadlineOf(target.sessionId).catch(() => null)
            if (closed) return
            if (next && Date.parse(next) > Date.now()) return schedule(next)
            client.close(4000, 'time over')
            upstream.close()
          }, left)
        }
        schedule(target.deadlineAt)
        if (!target.watch)
          lock = setInterval(async () => {
            const held = await coding
              .holdsBrowser(target.sessionId, target.browserKey ?? null)
              .catch(() => true)
            if (!held && !closed) close()
          }, lockCheckMs)
        client.on('message', (data, binary) => {
          if (upstream.readyState !== WebSocket.OPEN) return
          if (!target.watch || (target.views && VIEWS.includes(String(data)))) upstream.send(data, { binary })
        })
        upstream.on('message', (data, binary) => {
          if (client.readyState !== WebSocket.OPEN) return
          if (client.bufferedAmount > MAX_WAITING) return client.terminate()
          client.send(data, { binary })
        })
        client.on('close', close)
        upstream.on('close', close)
        client.on('error', close)
        upstream.on('error', close)
      })
    })
    return true
  }
}
