import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import WebSocket, { WebSocketServer } from 'ws'
import { RecruitingError } from '../context.js'
import { createTerminalRelay } from './relay.js'
import type { CodingService } from './service.js'

const listen = (server: http.Server) =>
  new Promise<number>((resolve) =>
    server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port)),
  )

describe('the terminal relay', () => {
  const servers: http.Server[] = []

  afterEach(async () => {
    for (const server of servers.splice(0)) {
      server.closeAllConnections()
      await new Promise((resolve) => server.close(resolve))
    }
  })

  async function setup(running: CodingService['running']) {
    const agentServer = http.createServer()
    const agentSockets = new WebSocketServer({ server: agentServer })
    const seen: { auth?: string; messages: string[] } = { messages: [] }
    agentSockets.on('connection', (socket, req) => {
      seen.auth = req.headers.authorization
      socket.send('welcome')
      socket.on('message', (data) => {
        seen.messages.push(String(data))
        socket.send(`echo:${data}`)
      })
    })
    const agentPort = await listen(agentServer)
    const relay = createTerminalRelay({ running } as CodingService, 'https://people.example.com')
    const app = http.createServer()
    app.on('upgrade', (req, socket, head) => {
      relay(req, socket, head).then((handled) => {
        if (!handled) socket.destroy()
      })
    })
    const appPort = await listen(app)
    servers.push(agentServer, app)
    return { agentPort, appPort, seen }
  }

  const connect = (port: number, path: string, origin = 'https://people.example.com') =>
    new Promise<{ ws?: WebSocket; status?: number; received: string[] }>((resolve) => {
      const received: string[] = []
      const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`, { headers: { origin } })
      ws.on('message', (data) => received.push(String(data)))
      ws.on('open', () => resolve({ ws, received }))
      ws.on('unexpected-response', (_req, res) => resolve({ status: res.statusCode, received }))
      ws.on('error', () => resolve({ status: 0, received }))
    })

  it('bridges the candidate terminal to the agent with the task token', async () => {
    let agentPort = 0
    const ctx = await setup(
      async () =>
        ({
          session: { deadlineAt: new Date(Date.now() + 60_000).toISOString() },
          agent: { terminalUrl: () => `ws://127.0.0.1:${agentPort}/terminal`, token: 'task-token' },
        }) as never,
    )
    agentPort = ctx.agentPort
    const { ws, received } = await connect(ctx.appPort, '/public/recruiting/coding/c_token1234567/terminal')
    ws?.send('{"type":"input","data":"ls"}')
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(ctx.seen.auth).toBe('Bearer task-token')
    expect(ctx.seen.messages).toEqual(['{"type":"input","data":"ls"}'])
    expect(received).toEqual(['welcome', 'echo:{"type":"input","data":"ls"}'])
    ws?.close()
  })

  it('refuses another origin, an unknown attempt and other paths', async () => {
    const ctx = await setup(async () => {
      throw new RecruitingError('not_found', 'trial not found')
    })
    expect(
      (
        await connect(
          ctx.appPort,
          '/public/recruiting/coding/c_token1234567/terminal',
          'https://evil.example',
        )
      ).status,
    ).toBe(403)
    expect((await connect(ctx.appPort, '/public/recruiting/coding/c_token1234567/terminal')).status).toBe(404)
    expect((await connect(ctx.appPort, '/somewhere/else')).status).toBe(0)
  })
})
