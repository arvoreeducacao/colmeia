import { EventEmitter } from 'node:events'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { WebSocketServer } from 'ws'
import { addressOf, listeningPorts, targetUrl } from './address.mjs'
import { createLiveBrowser, parseCommand, pickPage } from './live-browser.mjs'
import { createStaticServer } from './static-files.mjs'

const listen = (server) =>
  new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)))
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

describe('sandbox browser addresses', () => {
  const inside = { filesPort: 40_000, hidden: new Set([7681, 40_000]) }

  it('opens the apps of the candidate and the files of the workspace, and nothing else', () => {
    expect(targetUrl({ port: 5173, path: '/books?q=1#a' }, inside)).toBe('http://localhost:5173/books?q=1#a')
    expect(targetUrl({ port: 0, path: '/site/index.html' }, inside)).toBe(
      'http://localhost:40000/site/index.html',
    )
    expect(targetUrl({ port: 3000, path: '//evil.example' }, inside)).toBe(
      'http://localhost:3000/evil.example',
    )
    for (const port of [7681, 80, 70_000, Number.NaN])
      expect(targetUrl({ port, path: '/' }, inside)).toBeNull()
  })

  it('names a page by its port and path', () => {
    expect(addressOf('http://127.0.0.1:5173/a?b=1', 40_000)).toEqual({ port: 5173, path: '/a?b=1' })
    expect(addressOf('http://localhost:40000/index.html', 40_000)).toEqual({ port: 0, path: '/index.html' })
    expect(addressOf('https://example.com/', 40_000)).toBeNull()
    expect(addressOf('about:blank', 40_000)).toBeNull()
  })

  it('lists the ports that are listening, without the ones of the sandbox', () => {
    const table = [
      '  sl  local_address rem_address   st',
      '   0: 0100007F:1435 00000000:0000 0A',
      '   1: 0100007F:1E01 00000000:0000 0A',
      '   2: 0100007F:0BB8 00000000:0000 01',
      '   3: 00000000:0016 00000000:0000 0A',
    ].join('\n')
    expect(listeningPorts(table, new Set([7681]))).toEqual([5173])
  })
})

describe('sandbox browser commands', () => {
  it('keeps only known commands and bounded values', () => {
    expect(parseCommand('{"type":"size","width":99999,"height":1}')).toEqual({
      type: 'size',
      width: 2000,
      height: 200,
    })
    expect(
      parseCommand('{"type":"mouse","event":"mousePressed","x":10.4,"y":20,"button":"left","clickCount":1}'),
    ).toEqual({
      type: 'mouse',
      params: {
        type: 'mousePressed',
        x: 10,
        y: 20,
        button: 'left',
        buttons: 0,
        clickCount: 1,
        modifiers: 0,
      },
    })
    for (const bad of [
      'x',
      '{}',
      '{"type":"mouse","event":"drag"}',
      '{"type":"view","source":"other"}',
      '{"type":"eval","text":"1"}',
    ])
      expect(parseCommand(bad)).toBeNull()
  })

  it('finds the first real page the agent opened', () => {
    const page = { type: 'page', url: 'http://localhost:3000/', webSocketDebuggerUrl: 'ws://x' }
    expect(pickPage([{ type: 'page', url: 'about:blank', webSocketDebuggerUrl: 'ws://y' }, page])).toBe(page)
    expect(pickPage({})).toBeNull()
  })
})

describe('the live sandbox browser', () => {
  const closing = []

  afterEach(async () => {
    for (const close of closing.splice(0).reverse()) await close()
  })

  async function fakeChromium() {
    const calls = []
    const sockets = []
    const server = http.createServer((_req, res) => {
      const { port } = server.address()
      res.setHeader('content-type', 'application/json')
      res.end(
        JSON.stringify([
          {
            type: 'page',
            url: 'http://localhost:3000/',
            title: 'App',
            webSocketDebuggerUrl: `ws://127.0.0.1:${port}/1`,
          },
        ]),
      )
    })
    const wss = new WebSocketServer({ server })
    wss.on('connection', (ws) => {
      sockets.push(ws)
      ws.on('message', (raw) => {
        const { id, method, params } = JSON.parse(String(raw))
        calls.push([method, params])
        const result =
          method === 'Page.getNavigationHistory'
            ? {
                currentIndex: 1,
                entries: [{ url: 'about:blank' }, { url: 'http://localhost:3000/', title: 'App' }],
              }
            : {}
        ws.send(JSON.stringify({ id, result }))
      })
    })
    const port = await listen(server)
    closing.push(async () => {
      for (const socket of sockets) socket.terminate()
      wss.close()
      server.closeAllConnections()
      await new Promise((resolve) => server.close(resolve))
    })
    return { url: `http://127.0.0.1:${port}`, calls, sockets }
  }

  function client() {
    const socket = Object.assign(new EventEmitter(), {
      readyState: 1,
      bufferedAmount: 0,
      received: [],
      send(text) {
        this.received.push(JSON.parse(text))
      },
    })
    return socket
  }

  it('streams the page, sends the input of the candidate and ignores the one of a watcher', async () => {
    const chromium = await fakeChromium()
    const browser = createLiveBrowser({
      agentPort: 7681,
      filesPort: () => 40_000,
      chromium: async () => chromium.url,
      agentCdpUrl: 'http://127.0.0.1:1',
      ports: async () => '   0: 0100007F:0BB8 00000000:0000 0A',
    })
    closing.push(async () => browser.close())
    const candidate = client()
    const watcher = client()
    browser.attach(candidate)
    browser.attach(watcher, { watch: true })
    await vi.waitFor(
      () => expect(candidate.received).toContainEqual(expect.objectContaining({ type: 'page' })),
      { timeout: 4_000 },
    )
    expect(candidate.received).toContainEqual({ type: 'status', ports: [3000], agent: null })
    expect(candidate.received).toContainEqual({
      type: 'page',
      address: { port: 3000, path: '/' },
      url: 'http://localhost:3000/',
      title: 'App',
      canBack: false,
      canForward: false,
    })
    chromium.sockets[0].send(
      JSON.stringify({
        method: 'Page.screencastFrame',
        params: { data: 'anBn', sessionId: 7, metadata: { deviceWidth: 800, deviceHeight: 600 } },
      }),
    )
    candidate.emit('message', JSON.stringify({ type: 'open', port: 3000, path: '/books' }))
    candidate.emit('message', JSON.stringify({ type: 'open', port: 7681, path: '/' }))
    watcher.emit('message', JSON.stringify({ type: 'text', text: 'should not reach the page' }))
    await vi.waitFor(
      () => {
        expect(watcher.received).toContainEqual(expect.objectContaining({ type: 'frame' }))
        expect(chromium.calls.map(([method]) => method)).toContain('Page.screencastFrameAck')
        expect(chromium.calls.map(([method]) => method)).toContain('Page.navigate')
      },
      { timeout: 4_000 },
    )
    expect(watcher.received).toContainEqual({ type: 'frame', image: 'anBn', width: 800, height: 600 })
    expect(candidate.received).toContainEqual({ type: 'refused' })
    const methods = chromium.calls.map(([method]) => method)
    expect(methods).toContain('Page.screencastFrameAck')
    expect(methods).not.toContain('Input.insertText')
    expect(chromium.calls).toContainEqual(['Page.navigate', { url: 'http://localhost:3000/books' }])
  })

  it('survives a browser that refuses the connection or goes away while connecting', async () => {
    const server = http.createServer((_req, res) => {
      const { port } = server.address()
      res.end(
        JSON.stringify([
          { type: 'page', url: 'about:blank', title: '', webSocketDebuggerUrl: `ws://127.0.0.1:${port}/1` },
        ]),
      )
    })
    let refused = 0
    server.on('upgrade', (_req, socket) => {
      refused += 1
      socket.destroy()
    })
    const port = await listen(server)
    closing.push(async () => {
      server.closeAllConnections()
      await new Promise((resolve) => server.close(resolve))
    })
    const browser = createLiveBrowser({
      agentPort: 7681,
      filesPort: () => 40_000,
      chromium: async () => `http://127.0.0.1:${port}`,
      agentCdpUrl: 'http://127.0.0.1:1',
      ports: async () => '',
    })
    closing.push(async () => browser.close())
    const candidate = client()
    browser.attach(candidate)
    await vi.waitFor(() => expect(refused).toBeGreaterThan(0), { timeout: 4_000 })
    await wait(50)
    expect(candidate.received).toContainEqual({ type: 'status', ports: [], agent: null })
  })

  it('serves the files of the workspace to its own browser only inside the folder', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'agent-static-'))
    await writeFile(path.join(root, 'index.html'), '<h1>Loja</h1>')
    const server = createStaticServer(root)
    const port = await listen(server)
    closing.push(async () => {
      server.closeAllConnections()
      await new Promise((resolve) => server.close(resolve))
      await rm(root, { recursive: true, force: true })
    })
    const page = await fetch(`http://127.0.0.1:${port}/`)
    expect(page.headers.get('content-type')).toContain('text/html')
    expect(await page.text()).toBe('<h1>Loja</h1>')
    expect((await fetch(`http://127.0.0.1:${port}/..%2f..%2fetc%2fpasswd`)).status).toBe(404)
  })
})
