import type { IncomingMessage } from 'node:http'
import type { Duplex } from 'node:stream'
import WebSocket, { WebSocketServer } from 'ws'
import type { Viewer } from '../../core/types.js'
import { isPeopleTeam } from '../../flows/policy.js'
import type { AgentClient } from './agent.js'
import type { CodingService } from './service.js'

const TERMINAL_PATH = /^\/public\/recruiting\/coding\/([A-Za-z0-9_-]{10,200})\/terminal$/
const WATCH_PATH = /^\/api\/recruiting\/coding\/sessions\/([0-9a-f-]{36})\/terminal$/
const MAX_TIMER_MS = 2 ** 31 - 1

export type ViewerOf = (req: IncomingMessage) => Promise<Viewer | undefined>

type Target = { sessionId: string; deadlineAt: string; agent: AgentClient; watch: boolean }

export function createTerminalRelay(coding: CodingService, baseUrl: string, viewerOf?: ViewerOf) {
  const origin = new URL(baseUrl).origin
  const server = new WebSocketServer({ noServer: true, maxPayload: 1_000_000 })
  const refuse = (socket: Duplex, status: string) => socket.end(`HTTP/1.1 ${status}\r\n\r\n`)

  const resolve = async (req: IncomingMessage, pathname: string): Promise<Target | string | null> => {
    const candidate = TERMINAL_PATH.exec(pathname)?.[1]
    if (candidate) {
      try {
        const { session, agent } = await coding.running(candidate)
        return { sessionId: session.id, deadlineAt: session.deadlineAt, agent, watch: false }
      } catch {
        return '404 Not Found'
      }
    }
    const watched = WATCH_PATH.exec(pathname)?.[1]
    if (!watched) return null
    const viewer = viewerOf ? await viewerOf(req).catch(() => undefined) : undefined
    if (!viewer) return '401 Unauthorized'
    if (!isPeopleTeam(viewer)) return '403 Forbidden'
    try {
      const { session, agent } = await coding.watch(watched)
      return { sessionId: session.id, deadlineAt: session.deadlineAt, agent, watch: true }
    } catch {
      return '404 Not Found'
    }
  }

  return async function onUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): Promise<boolean> {
    const pathname = new URL(req.url ?? '/', 'http://colmeia').pathname
    if (!TERMINAL_PATH.test(pathname) && !WATCH_PATH.test(pathname)) return false
    if (req.headers.origin !== origin) {
      refuse(socket, '403 Forbidden')
      return true
    }
    const target = await resolve(req, pathname)
    if (target === null) return false
    if (typeof target === 'string') {
      refuse(socket, target)
      return true
    }
    const upstream = new WebSocket(target.agent.terminalUrl(target.watch ? 'watch' : undefined), {
      headers: { authorization: `Bearer ${target.agent.token}` },
      handshakeTimeout: 10_000,
    })
    upstream.once('error', () => refuse(socket, '502 Bad Gateway'))
    upstream.once('open', () => {
      upstream.removeAllListeners('error')
      server.handleUpgrade(req, socket, head, (client) => {
        let timer: ReturnType<typeof setTimeout> | undefined
        let closed = false
        const close = () => {
          closed = true
          clearTimeout(timer)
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
        client.on('message', (data, binary) => {
          if (!target.watch && upstream.readyState === WebSocket.OPEN) upstream.send(data, { binary })
        })
        upstream.on('message', (data, binary) => {
          if (client.readyState === WebSocket.OPEN) client.send(data, { binary })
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
