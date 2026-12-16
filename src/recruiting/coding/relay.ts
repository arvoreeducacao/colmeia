import type { IncomingMessage } from 'node:http'
import type { Duplex } from 'node:stream'
import WebSocket, { WebSocketServer } from 'ws'
import type { CodingService } from './service.js'

const TERMINAL_PATH = /^\/public\/recruiting\/coding\/([A-Za-z0-9_-]{10,200})\/terminal$/

export function createTerminalRelay(coding: CodingService, baseUrl: string) {
  const origin = new URL(baseUrl).origin
  const server = new WebSocketServer({ noServer: true, maxPayload: 1_000_000 })
  const refuse = (socket: Duplex, status: string) => socket.end(`HTTP/1.1 ${status}\r\n\r\n`)

  return async function onUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): Promise<boolean> {
    const match = TERMINAL_PATH.exec(new URL(req.url ?? '/', 'http://colmeia').pathname)
    if (!match?.[1]) return false
    if (req.headers.origin !== origin) {
      refuse(socket, '403 Forbidden')
      return true
    }
    let target: Awaited<ReturnType<CodingService['running']>>
    try {
      target = await coding.running(match[1])
    } catch {
      refuse(socket, '404 Not Found')
      return true
    }
    const upstream = new WebSocket(target.agent.terminalUrl(), {
      headers: { authorization: `Bearer ${target.agent.token}` },
      handshakeTimeout: 10_000,
    })
    upstream.once('error', () => refuse(socket, '502 Bad Gateway'))
    upstream.once('open', () => {
      upstream.removeAllListeners('error')
      server.handleUpgrade(req, socket, head, (client) => {
        const left = Math.max(0, Date.parse(target.session.deadlineAt) - Date.now())
        const timer = setTimeout(() => {
          client.close(4000, 'time over')
          upstream.close()
        }, left)
        client.on('message', (data, binary) => {
          if (upstream.readyState === WebSocket.OPEN) upstream.send(data, { binary })
        })
        upstream.on('message', (data, binary) => {
          if (client.readyState === WebSocket.OPEN) client.send(data, { binary })
        })
        const close = () => {
          clearTimeout(timer)
          if (client.readyState === WebSocket.OPEN) client.close()
          if (upstream.readyState === WebSocket.OPEN) upstream.close()
        }
        client.on('close', close)
        upstream.on('close', close)
        client.on('error', close)
        upstream.on('error', close)
      })
    })
    return true
  }
}
