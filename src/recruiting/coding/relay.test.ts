import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import WebSocket, { WebSocketServer } from 'ws'
import { people } from '../../core/fixtures.js'
import type { Viewer } from '../../core/types.js'
import { RecruitingError } from '../context.js'
import type { RefusalLog } from './refusals.js'
import { createTerminalRelay, type ViewerOf } from './relay.js'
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

  async function setup(
    running: CodingService['running'],
    more: Partial<
      Pick<CodingService, 'watch' | 'deadlineOf' | 'canWatch' | 'guardBrowser' | 'holdsBrowser'>
    > = {},
    viewerOf?: ViewerOf,
    refused?: RefusalLog,
  ) {
    const agentServer = http.createServer()
    const agentSockets = new WebSocketServer({ server: agentServer })
    const seen: { auth?: string; url?: string; messages: string[] } = { messages: [] }
    agentSockets.on('connection', (socket, req) => {
      seen.auth = req.headers.authorization
      seen.url = req.url
      socket.send('welcome')
      socket.on('message', (data) => {
        seen.messages.push(String(data))
        socket.send(`echo:${data}`)
      })
    })
    const agentPort = await listen(agentServer)
    const relay = createTerminalRelay(
      {
        running,
        deadlineOf: async () => null,
        guardBrowser: async () => undefined,
        holdsBrowser: async () => true,
        ...more,
      } as CodingService,
      'https://people.example.com',
      viewerOf,
      refused,
      20,
    )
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

  const connect = (port: number, path: string, origin = 'https://people.example.com', cookie = '') =>
    new Promise<{ ws?: WebSocket; status?: number; received: string[] }>((resolve) => {
      const received: string[] = []
      const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`, { headers: { origin, cookie } })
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
          agent: {
            terminalUrl: (mode?: string) => `ws://127.0.0.1:${agentPort}/terminal?mode=${mode}`,
            browserUrl: () => `ws://127.0.0.1:${agentPort}/browser/live`,
            token: 'task-token',
          },
        }) as never,
    )
    agentPort = ctx.agentPort
    const browser = await connect(ctx.appPort, '/public/recruiting/coding/c_token1234567/browser')
    expect(ctx.seen.url).toBe('/browser/live')
    browser.ws?.close()
    const { ws, received } = await connect(ctx.appPort, '/public/recruiting/coding/c_token1234567/terminal')
    ws?.send('{"type":"input","data":"ls"}')
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(ctx.seen.auth).toBe('Bearer task-token')
    expect(ctx.seen.url).toBe('/terminal?mode=launch')
    expect(ctx.seen.messages).toEqual(['{"type":"input","data":"ls"}'])
    expect(received).toEqual(['welcome', 'echo:{"type":"input","data":"ls"}'])
    ws?.close()
  })

  it('lets the people team and the interviewer watch the terminal without typing, and only them', async () => {
    let agentPort = 0
    const sessionId = '6f1c2a34-7b8d-4e9f-a0b1-c2d3e4f5a6b7'
    const viewers: Record<string, Viewer> = {
      team: { personId: people.peopleTeam, roles: ['people_team'] },
      manager: { personId: people.manager, roles: ['employee'] },
      interviewer: { personId: people.peer, roles: ['employee'] },
    }
    const ctx = await setup(
      async () => {
        throw new RecruitingError('not_found', 'trial not found')
      },
      {
        canWatch: async (viewer, id) => id === sessionId && viewer.personId !== people.manager,
        watch: async (id) =>
          ({
            session: { id, deadlineAt: new Date(Date.now() + 60_000).toISOString() },
            agent: {
              terminalUrl: (mode?: string) =>
                `ws://127.0.0.1:${agentPort}/terminal${mode ? `?mode=${mode}` : ''}`,
              browserUrl: () => `ws://127.0.0.1:${agentPort}/browser/live?mode=watch`,
              token: 'task-token',
            },
          }) as never,
      },
      async (req) => viewers[/colmeia_session=(\w+)/.exec(req.headers.cookie ?? '')?.[1] ?? ''],
    )
    agentPort = ctx.agentPort
    const path = `/api/recruiting/coding/sessions/${sessionId}/terminal`
    expect((await connect(ctx.appPort, path)).status).toBe(401)
    expect((await connect(ctx.appPort, path, undefined, 'colmeia_session=manager')).status).toBe(404)
    const otherAttempt = path.replace('6f1c', '7f1c')
    expect((await connect(ctx.appPort, otherAttempt, undefined, 'colmeia_session=interviewer')).status).toBe(
      404,
    )
    const { ws, received } = await connect(ctx.appPort, path, undefined, 'colmeia_session=interviewer')
    ws?.send('{"type":"input","data":"rm -rf ."}')
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(ctx.seen.url).toBe('/terminal?mode=watch')
    expect(ctx.seen.messages).toEqual([])
    expect(received).toEqual(['welcome'])
    ws?.close()
    const browserPath = path.replace('/terminal', '/browser/live')
    const browser = await connect(ctx.appPort, browserPath, undefined, 'colmeia_session=team')
    browser.ws?.send('{"type":"open","port":3000,"path":"/"}')
    browser.ws?.send('{"type":"view","source":"agent"}')
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(ctx.seen.messages).toEqual(['{"type":"view","source":"agent"}'])
    browser.ws?.close()
  })

  it('keeps the terminal open when the deadline moved, and closes it at the new one', async () => {
    let agentPort = 0
    const moved = { at: '' }
    const ctx = await setup(
      async () =>
        ({
          session: { id: 's1', deadlineAt: new Date(Date.now() + 50).toISOString() },
          agent: { terminalUrl: () => `ws://127.0.0.1:${agentPort}/terminal`, token: 'task-token' },
        }) as never,
      { deadlineOf: async () => moved.at },
    )
    agentPort = ctx.agentPort
    moved.at = new Date(Date.now() + 300).toISOString()
    const { ws } = await connect(ctx.appPort, '/public/recruiting/coding/c_token1234567/terminal')
    const closed = new Promise<number>((resolve) => ws?.on('close', (code) => resolve(code)))
    await new Promise((resolve) => setTimeout(resolve, 150))
    expect(ws?.readyState).toBe(WebSocket.OPEN)
    expect(await closed).toBe(4000)
  })

  it.each(['terminal', 'browser'])(
    'records a %s that answers with a redirect, and goes nowhere',
    async (screen) => {
      let elsewhere = 0
      const other = http.createServer((_req, res) => {
        elsewhere++
        res.end()
      })
      const otherPort = await listen(other)
      const redirecting = http.createServer()
      redirecting.on('upgrade', (_req, socket) =>
        socket.end(`HTTP/1.1 302 Found\r\nlocation: http://127.0.0.1:${otherPort}/\r\n\r\n`),
      )
      const port = await listen(redirecting)
      servers.push(other, redirecting)
      const refused: unknown[] = []
      const ctx = await setup(
        async () =>
          ({
            session: { id: 's1', deadlineAt: new Date(Date.now() + 60_000).toISOString() },
            agent: {
              terminalUrl: () => `ws://127.0.0.1:${port}/terminal?mode=launch`,
              browserUrl: () => `ws://127.0.0.1:${port}/browser/live`,
              token: 'task-token',
            },
          }) as never,
        {},
        undefined,
        (refusal) => refused.push(refusal),
      )
      const path = `/public/recruiting/coding/c_token1234567/${screen}`
      expect((await connect(ctx.appPort, path)).status).toBe(502)
      const step = screen === 'terminal' ? '/terminal' : '/browser/live'
      expect(refused).toEqual([{ kind: 'redirect', step, scope: 's1' }])
      expect(elsewhere).toBe(0)
    },
  )

  it.each(['terminal', 'browser'])('closes a %s that sends more than the limit', async (screen) => {
    const flood = http.createServer()
    new WebSocketServer({ server: flood }).on('connection', (socket) =>
      setTimeout(() => socket.send(Buffer.alloc(9 * 1024 * 1024)), 50),
    )
    const port = await listen(flood)
    servers.push(flood)
    const refused: { kind: string }[] = []
    const url = () => `ws://127.0.0.1:${port}/${screen}`
    const ctx = await setup(
      async () =>
        ({
          session: { id: 's1', deadlineAt: new Date(Date.now() + 60_000).toISOString() },
          agent: { terminalUrl: url, browserUrl: url, token: 'task-token' },
        }) as never,
      {},
      undefined,
      (refusal) => refused.push(refusal),
    )
    const { ws, received } = await connect(ctx.appPort, `/public/recruiting/coding/c_token1234567/${screen}`)
    await new Promise((resolve) => ws?.on('close', resolve))
    expect(received).toEqual([])
    expect(refused.map((refusal) => refusal.kind)).toEqual(['too_large'])
  })

  it('opens only in the browser that holds the interview, and closes when another one takes it', async () => {
    let agentPort = 0
    const mine = 'k'.repeat(43)
    let holder = mine
    const ctx = await setup(
      async () =>
        ({
          session: { id: 's1', deadlineAt: new Date(Date.now() + 60_000).toISOString() },
          agent: { terminalUrl: () => `ws://127.0.0.1:${agentPort}/terminal`, token: 'task-token' },
        }) as never,
      {
        guardBrowser: async (_token, key) => {
          if (key !== holder) throw new RecruitingError('in_use', 'open in another browser')
        },
        holdsBrowser: async (_id, key) => key === holder,
      },
    )
    agentPort = ctx.agentPort
    const at = '/public/recruiting/coding/c_token1234567/terminal'
    const site = 'https://people.example.com'
    expect((await connect(ctx.appPort, at)).status).toBe(404)
    expect((await connect(ctx.appPort, at, site, `colmeia_coding=${'x'.repeat(43)}`)).status).toBe(404)
    const { ws } = await connect(ctx.appPort, at, site, `colmeia_coding=${mine}`)
    const closed = new Promise((resolve) => ws?.once('close', resolve))
    await new Promise((resolve) => setTimeout(resolve, 60))
    expect(ws?.readyState).toBe(WebSocket.OPEN)
    holder = 'n'.repeat(43)
    await closed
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
