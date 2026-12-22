import { createServer, type IncomingMessage, request, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { Readable } from 'node:stream'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import {
  isPublicAddress,
  openMcpStream,
  RELAY_LIMITS,
  type RelayCall,
  relayMcpCall,
  relayStreamMessage,
  type Send,
} from './mcp-relay.js'
import type { RemoteMcpServer } from './mcp-servers.js'

const KEY = 'candidate-key-123456'
const PUBLIC = '93.184.216.34'

const remote = (url = 'https://mcp.example.com/mcp'): RemoteMcpServer => ({
  name: 'notes',
  kind: 'remote',
  transport: 'http',
  url,
  headers: { authorization: `Bearer ${KEY}` },
})
const listTools: RelayCall = {
  method: 'POST',
  body: JSON.stringify({ jsonrpc: '2.0', id: 7, method: 'tools/list' }),
  sessionId: 'mcp-session',
  protocolVersion: '2025-06-18',
}

describe('the relay to an MCP server at an internet address', () => {
  let server: Server
  let port = 0
  let handle: (req: IncomingMessage, res: ServerResponse) => void
  let seen: { host: string; path: string; address: string; headers: IncomingMessage['headers'] }[]
  let addresses: Record<string, string[]>

  const send: Send = (url, address, { method, headers, body, signal }) =>
    new Promise((resolve, reject) => {
      const call = request(
        { host: '127.0.0.1', port, path: `${url.pathname}${url.search}`, method, headers, signal },
        resolve,
      )
      call.on('error', reject)
      call.end(body ?? undefined)
      call.on('response', () => {
        const last = seen.at(-1)
        if (last) Object.assign(last, { host: url.hostname, address })
      })
    })
  const resolve = async (host: string) => addresses[host] ?? [PUBLIC]
  const relay = (target = remote(), limits: Partial<Record<keyof typeof RELAY_LIMITS, number>> = {}) =>
    relayMcpCall(target, listTools, { resolve, send, limits: { ...RELAY_LIMITS, ...limits } })
  const json = (res: ServerResponse, value: unknown) => {
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify(value))
  }

  beforeAll(async () => {
    server = createServer((req, res) => {
      seen.push({ host: '', path: req.url ?? '', address: '', headers: req.headers })
      handle(req, res)
    })
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
    port = (server.address() as AddressInfo).port
  })
  afterAll(() => {
    server.closeAllConnections()
    server.close()
  })
  beforeEach(() => {
    seen = []
    addresses = {}
    handle = (_req, res) => json(res, { jsonrpc: '2.0', id: 7, result: { tools: [] } })
  })

  it('calls the checked address with the key of the candidate and nothing else', async () => {
    const reply = await relay()
    expect(JSON.parse(reply.body)).toEqual({ jsonrpc: '2.0', id: 7, result: { tools: [] } })
    expect(seen).toHaveLength(1)
    expect(seen[0]).toMatchObject({ host: 'mcp.example.com', address: PUBLIC, path: '/mcp' })
    const { connection: _connection, host: _host, ...headers } = seen[0]?.headers ?? {}
    expect(headers).toEqual({
      authorization: `Bearer ${KEY}`,
      accept: 'application/json, text/event-stream',
      'accept-encoding': 'identity',
      'user-agent': 'mcp-relay',
      'content-type': 'application/json',
      'content-length': String(listTools.body?.length),
      'mcp-protocol-version': '2025-06-18',
      'mcp-session-id': 'mcp-session',
    })
  })

  it.each([
    'http://mcp.example.com/mcp',
    'https://mcp.example.com:8443/mcp',
    'https://user:pass@mcp.example.com/mcp',
    'https://127.0.0.1/mcp',
    'https://169.254.169.254/latest/meta-data',
    'https://2130706433/mcp',
    'https://0x7f.1/mcp',
    'https://[::1]/mcp',
    'https://[::ffff:10.0.0.1]/mcp',
  ])('never calls %s', async (url) => {
    await expect(relay(remote(url))).rejects.toMatchObject({ code: 'address' })
    expect(seen).toHaveLength(0)
  })

  it.each([
    ['loopback', ['127.0.0.1']],
    ['private', ['10.1.2.3']],
    ['private', ['172.20.0.9']],
    ['private', ['192.168.0.10']],
    ['carrier', ['100.64.0.1']],
    ['metadata', ['169.254.169.254']],
    ['task credentials', ['169.254.170.2']],
    ['multicast', ['224.0.0.1']],
    ['one public and one private', [PUBLIC, '10.0.0.1']],
    ['nothing', []],
  ])('refuses a name that resolves to %s', async (_kind, found) => {
    addresses['mcp.example.com'] = found
    await expect(relay()).rejects.toMatchObject({ code: 'address' })
    expect(seen).toHaveLength(0)
  })

  it.each([
    ['plain http', 'http://mcp.example.com/other'],
    ['the metadata address', 'https://169.254.169.254/latest/meta-data'],
    ['a name inside the network', 'https://inside.example.com/admin'],
  ])('checks the address again when a redirect goes to %s', async (_kind, location) => {
    addresses['inside.example.com'] = ['10.0.0.8']
    handle = (_req, res) => res.writeHead(307, { location }).end()
    await expect(relay()).rejects.toMatchObject({ code: 'redirect' })
    expect(seen).toHaveLength(1)
  })

  it('resolves the name again at each redirect, so a name that moves inside is refused', async () => {
    handle = (_req, res) => {
      addresses['mcp.example.com'] = ['10.0.0.8']
      res.writeHead(307, { location: '/again' }).end()
    }
    await expect(relay()).rejects.toMatchObject({ code: 'redirect' })
    expect(seen).toHaveLength(1)
  })

  it('leaves the key behind when a redirect goes to another address', async () => {
    handle = (req, res) => {
      if (req.url === '/mcp') res.writeHead(308, { location: 'https://other.example.org/x' }).end()
      else json(res, { jsonrpc: '2.0', id: 7, result: {} })
    }
    await relay()
    expect(seen).toHaveLength(2)
    expect(seen[1]?.host).toBe('other.example.org')
    expect(seen[1]?.headers.authorization).toBeUndefined()
    expect(seen[1]?.headers['mcp-session-id']).toBeUndefined()
  })

  it('stops a redirect that never ends', async () => {
    handle = (_req, res) => res.writeHead(307, { location: '/mcp' }).end()
    await expect(relay()).rejects.toMatchObject({ code: 'redirect' })
    expect(seen).toHaveLength(RELAY_LIMITS.redirects + 1)
  })

  it('stops at the size and time limits', async () => {
    handle = (_req, res) => json(res, 'x'.repeat(5_000))
    await expect(relay(remote(), { replyBytes: 1_000 })).rejects.toMatchObject({ code: 'too_large' })
    handle = () => undefined
    await expect(relay(remote(), { timeoutMs: 80 })).rejects.toMatchObject({ code: 'too_slow' })
    handle = (_req, res) => {
      res.setHeader('content-type', 'application/json')
      res.write('{')
    }
    await expect(relay(remote(), { timeoutMs: 80 })).rejects.toMatchObject({ code: 'too_slow' })
  })

  it('reads a stream of events until the answer, even when the server keeps it open', async () => {
    handle = (_req, res) => {
      res.setHeader('content-type', 'text/event-stream')
      res.write('data: {"jsonrpc":"2.0","method":"notifications/progress"}\n\n')
      res.write('data: {"jsonrpc":"2.0","id":7,"result":{}}\n\n')
    }
    const reply = await relay(remote(), { timeoutMs: 5_000 })
    expect(reply.contentType).toBe('text/event-stream')
    expect(reply.body).toContain('"id":7')
  })

  it('reads a large answer in small pieces without holding the app', async () => {
    const pieces = (last: string) => [...Array.from({ length: 30_000 }, () => 'data: a\n'.repeat(16)), last]
    const slowServer = (last: string): Send => {
      const reply = Readable.from(pieces(last).map((piece) => Buffer.from(piece)))
      return async () =>
        Object.assign(reply, {
          statusCode: 200,
          headers: { 'content-type': 'text/event-stream' },
        }) as unknown as IncomingMessage
    }
    const answer = '\n\r\ndata: {"jsonrpc":"2.0","id":7,"result":"é"}\r\n\r\n'
    const since = Date.now()
    const reply = await relayMcpCall(remote(), listTools, { resolve, send: slowServer(answer) })
    const stream = await openMcpStream(
      { ...remote(), transport: 'sse' },
      { isOpen: async () => true, onClose: () => undefined },
      { resolve, send: slowServer(answer) },
    )
    const streamed = await new Response(stream).text()
    expect(Date.now() - since).toBeLessThan(4_000)
    expect(reply.body).toContain('"result":"é"')
    expect(streamed).toContain('"result":"é"')
  })

  it('takes the key out of an answer that repeats it', async () => {
    handle = (req, res) => json(res, { got: req.headers.authorization, at: req.url })
    const { body } = await relay(remote('https://mcp.example.com/s/secret-path/mcp?token=secret-query'))
    expect(body).not.toContain(KEY)
    expect(body).not.toMatch(/secret-(path|query)/)
  })

  it('passes no page, no compressed body and no refusal on', async () => {
    handle = (_req, res) => {
      res.setHeader('content-type', 'text/html')
      res.end('<h1>hi</h1>')
    }
    await expect(relay()).rejects.toMatchObject({ code: 'unreadable' })
    handle = (_req, res) => {
      res.setHeader('content-encoding', 'gzip')
      json(res, {})
    }
    await expect(relay()).rejects.toMatchObject({ code: 'unreadable' })
    handle = (_req, res) => res.writeHead(401, { 'www-authenticate': 'Bearer' }).end(KEY)
    const refusal = await relay().catch((error: Error) => error)
    expect(refusal).toMatchObject({ code: 'refused' })
    expect(String(refusal)).not.toContain(KEY)
  })

  describe('with the old event stream', () => {
    const old = (url = 'https://mcp.example.com/sse?token=secret-query'): RemoteMcpServer => ({
      ...remote(url),
      transport: 'sse',
    })
    const options = (limits: Partial<Record<keyof typeof RELAY_LIMITS, number>> = {}) => ({
      resolve,
      send,
      limits: { ...RELAY_LIMITS, ...limits },
    })
    const open = async (
      events: string[],
      { limits = {}, isOpen = async () => true, target = old() } = {} as {
        limits?: Partial<Record<keyof typeof RELAY_LIMITS, number>>
        isOpen?: () => Promise<boolean>
        target?: RemoteMcpServer
      },
    ) => {
      handle = (_req, res) => {
        res.setHeader('content-type', 'text/event-stream')
        for (const event of events) res.write(event)
      }
      let closes = 0
      const stream = await openMcpStream(target, { isOpen, onClose: () => (closes += 1) }, options(limits))
      const reader = stream.pipeThrough(new TextDecoderStream()).getReader()
      return { reader, closes: () => closes }
    }
    const endpoint = 'event: endpoint\ndata: /messages?session=abc&token=secret-query\n\n'
    const all = async (reader: ReadableStreamDefaultReader<string>) => {
      let text = ''
      for (let part = await reader.read(); !part.done; part = await reader.read()) text += part.value
      return text
    }

    it('gives the environment an address of its own, with no key in it, and sends messages through', async () => {
      const { reader, closes } = await open([endpoint])
      const first = (await reader.read()).value ?? ''
      expect(first).toMatch(/^event: endpoint\ndata: message\?to=\S+\n\n$/)
      expect(first).not.toContain('secret-query')
      expect(seen[0]?.headers.authorization).toBe(`Bearer ${KEY}`)
      const to = new URL(first.split('data: ')[1]?.trim() ?? '', 'http://app.internal/').searchParams.get(
        'to',
      )
      handle = (_req, res) => res.writeHead(202).end('Accepted')
      await relayStreamMessage(old(), { endpoint: to ?? '', body: '{}' }, options())
      expect(seen[1]).toMatchObject({ address: PUBLIC, path: '/messages?session=abc&token=secret-query' })
      expect(seen[1]?.headers.authorization).toBe(`Bearer ${KEY}`)
      await reader.cancel()
      expect(closes()).toBe(1)
    })

    it('puts split events together and hides a key that comes back', async () => {
      const { reader } = await open([endpoint, 'data: {"key":"candidate-', 'key-123456","ok":"é"}\n', '\n'])
      await reader.read()
      const event = (await reader.read()).value ?? ''
      expect(event).toContain('"ok":"é"')
      expect(event).not.toContain(KEY)
      await reader.cancel()
    })

    it.each([
      ['another host', 'https://evil.example.com/messages'],
      ['a closed address', 'https://169.254.169.254/latest'],
    ])('ends when the server points to %s', async (_name, target) => {
      const { reader, closes } = await open([`event: endpoint\ndata: ${target}\n\n`])
      expect(await all(reader)).toBe('')
      expect(closes()).toBe(1)
    })

    it.each(['https://evil.example.com/x', '//evil.example.com/x', '\\\\evil.example.com', ''])(
      'never sends a message to %s',
      async (target) => {
        await expect(
          relayStreamMessage(old(), { endpoint: target, body: '{}' }, options()),
        ).rejects.toMatchObject({ code: 'address' })
        expect(seen).toHaveLength(0)
      },
    )

    it('never opens or sends to a name that resolves inside', async () => {
      addresses['mcp.example.com'] = ['10.0.0.1']
      await expect(open([])).rejects.toMatchObject({ code: 'address' })
      await expect(
        relayStreamMessage(old(), { endpoint: '/messages', body: '{}' }, options()),
      ).rejects.toMatchObject({ code: 'address' })
      expect(seen).toHaveLength(0)
    })

    it('ends with the interview, and at the size limit', async () => {
      const over = await open([endpoint], { limits: { beatMs: 30 }, isOpen: async () => false })
      expect(await all(over.reader)).toContain('endpoint')
      expect(over.closes()).toBe(1)
      const big = await open([endpoint, `data: ${'x'.repeat(3_000)}\n\n`], { limits: { streamBytes: 1_000 } })
      expect(await all(big.reader)).not.toContain('xxx')
    })

    it('refuses an answer that is not a stream', async () => {
      const wait = openMcpStream(old(), { isOpen: async () => true, onClose: () => undefined }, options())
      await expect(wait).rejects.toMatchObject({ code: 'unreadable' })
    })
  })

  it('knows what a public address is', () => {
    expect([PUBLIC, '8.8.8.8', '172.15.0.1', '100.128.0.1'].every(isPublicAddress)).toBe(true)
    expect(['::1', '2606:4700::1111', '0.0.0.0', '198.18.0.1', 'example.com'].some(isPublicAddress)).toBe(
      false,
    )
  })
})
