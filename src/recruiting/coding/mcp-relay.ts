import { lookup } from 'node:dns/promises'
import type { IncomingMessage } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { BlockList, isIP, isIPv4 } from 'node:net'
import type { RemoteMcpServer } from './mcp-servers.js'

export const RELAY_LIMITS = {
  requestBytes: 1024 * 1024,
  replyBytes: 4 * 1024 * 1024,
  timeoutMs: 60_000,
  redirects: 3,
  calls: 1_000,
  atOnce: 4,
  streams: 20,
  streamBytes: 32 * 1024 * 1024,
  beatMs: 20_000,
} as const
export type RelayLimits = { [Key in keyof typeof RELAY_LIMITS]: number }

const relayFailures = {
  address: 'This server address is not allowed.',
  redirect: 'The server redirects to an address that is not allowed.',
  too_large: 'The server answered more than the limit.',
  too_slow: 'The server took too long to answer.',
  refused: 'The server refused the call.',
  unreadable: 'The server answered in a format that is not accepted.',
  unreachable: 'The server did not answer.',
} as const
export type RelayFailure = keyof typeof relayFailures

export class RelayError extends Error {
  constructor(readonly code: RelayFailure) {
    super(relayFailures[code])
  }
}

const closed = new BlockList()
for (const [address, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const)
  closed.addSubnet(address, prefix, 'ipv4')

export const isPublicAddress = (address: string): boolean => isIPv4(address) && !closed.check(address, 'ipv4')

export type Resolve = (host: string) => Promise<string[]>
export type Outgoing = {
  method: string
  headers: Record<string, string>
  body: string | null
  signal: AbortSignal
}
export type Send = (url: URL, address: string, outgoing: Outgoing) => Promise<IncomingMessage>

const resolveIpv4: Resolve = async (host) =>
  (await lookup(host, { all: true, family: 4 })).map(({ address }) => address)

const sendPinned: Send = (url, address, { method, headers, body, signal }) =>
  new Promise((resolve, reject) => {
    const call = httpsRequest(
      {
        host: address,
        port: 443,
        servername: url.hostname,
        path: `${url.pathname}${url.search}`,
        method,
        headers: { ...headers, host: url.host },
        agent: false,
        signal,
      },
      resolve,
    )
    call.on('error', reject)
    call.end(body ?? undefined)
  })

async function publicAddressOf(url: URL, resolve: Resolve): Promise<string | null> {
  if (url.protocol !== 'https:' || url.port || url.username || url.password) return null
  if (isIP(url.hostname.replace(/^\[|\]$/g, ''))) return null
  const found = await resolve(url.hostname).catch(() => {
    throw new RelayError('unreachable')
  })
  return found.length && found.every(isPublicAddress) ? (found[0] ?? null) : null
}

const idsOf = (body: string | null): Set<unknown> => {
  if (!body) return new Set()
  const messages = [JSON.parse(body)].flat() as { id?: unknown; method?: unknown }[]
  return new Set(messages.flatMap((message) => (message?.method && message.id != null ? [message.id] : [])))
}

const BLANK_LINE = /\r?\n\r?\n/

class ByteStore {
  private held = Buffer.alloc(16 * 1024)
  size = 0

  add(chunk: Buffer): void {
    const needed = this.size + chunk.length
    if (needed > this.held.length) {
      const larger = Buffer.alloc(Math.max(needed, this.held.length * 2))
      this.held.copy(larger, 0, 0, this.size)
      this.held = larger
    }
    chunk.copy(this.held, this.size)
    this.size = needed
  }

  from(start: number): Buffer {
    return this.held.subarray(start, this.size)
  }

  drop(count: number): void {
    this.held.copy(this.held, 0, count, this.size)
    this.size -= count
  }
}

class EventReader {
  private readonly pending = new ByteStore()

  get size(): number {
    return this.pending.size
  }

  add(chunk: Buffer): string[] {
    const edge = Math.max(0, this.pending.size - 3)
    this.pending.add(chunk)
    if (!BLANK_LINE.test(this.pending.from(edge).toString('latin1'))) return []
    const events = this.pending.from(0).toString('latin1').split(BLANK_LINE)
    this.pending.drop(this.pending.size - (events.pop() ?? '').length)
    return events.map((event) => Buffer.from(event, 'latin1').toString('utf8'))
  }
}

function settle(events: string[], left: Set<unknown>): boolean {
  for (const event of events) {
    const data = event
      .split(/\r?\n/)
      .flatMap((line) => (line.startsWith('data:') ? [line.slice(5).trimStart()] : []))
      .join('\n')
    try {
      const message = JSON.parse(data) as { id?: unknown; method?: unknown }
      if (!message.method) left.delete(message.id)
    } catch {}
  }
  return left.size === 0
}

async function readReply(
  reply: IncomingMessage,
  limit: number,
  waiting: Set<unknown> | null,
): Promise<string> {
  const whole = new ByteStore()
  const events = waiting?.size ? new EventReader() : null
  for await (const chunk of reply as AsyncIterable<Buffer>) {
    if (whole.size + chunk.length > limit) throw new RelayError('too_large')
    whole.add(chunk)
    if (events && waiting && settle(events.add(chunk), waiting)) break
  }
  return whole.from(0).toString('utf8')
}

const secretsOf = (server: RemoteMcpServer): string[] => {
  const url = new URL(server.url)
  const queries = [...url.searchParams.values()]
  return [
    ...new Set([
      ...Object.values(server.headers).flatMap((value) => [value, value.replace(/^\S+\s+/, '')]),
      ...queries,
      ...queries.map(encodeURIComponent),
      `${url.pathname}${url.search}`,
    ]),
  ]
    .filter((secret) => secret.length >= 8)
    .sort((a, b) => b.length - a.length)
}

const withoutSecrets = (text: string, server: RemoteMcpServer): string =>
  secretsOf(server).reduce((left, secret) => left.replaceAll(secret, '•••'), text)

export type RelayCall = {
  method: 'POST' | 'DELETE'
  body: string | null
  sessionId: string | null
  protocolVersion: string | null
}
export type RelayReply = {
  status: number
  body: string
  contentType: string | null
  sessionId: string | null
}
export type RelayOptions = { resolve?: Resolve; send?: Send; limits?: RelayLimits }

const PASSED_STATUS = new Set([200, 202, 204, 400, 404, 405])
const REDIRECTS = new Set([307, 308])
const ANY_REDIRECT = new Set([301, 302, 303, 307, 308])

type Request = {
  start: URL
  method: string
  body: string | null
  headers: Record<string, string>
  ownHeaders?: Record<string, string>
  signal: AbortSignal
}

async function reach(
  server: RemoteMcpServer,
  { start, method, body, headers, ownHeaders = {}, signal }: Request,
  { resolve = resolveIpv4, send = sendPinned, limits = RELAY_LIMITS }: RelayOptions,
): Promise<{ reply: IncomingMessage; url: URL }> {
  const home = new URL(server.url)
  let url = start
  for (let hop = 0; hop <= limits.redirects; hop += 1) {
    const address = await publicAddressOf(url, resolve)
    if (!address) throw new RelayError(hop ? 'redirect' : 'address')
    const own = url.origin === home.origin
    const reply = await send(url, address, {
      method,
      body,
      signal,
      headers: {
        ...(own ? server.headers : {}),
        'accept-encoding': 'identity',
        'user-agent': 'mcp-relay',
        ...(body === null
          ? {}
          : {
              'content-type': 'application/json',
              'content-length': String(Buffer.byteLength(body, 'utf8')),
            }),
        ...headers,
        ...(own ? ownHeaders : {}),
      },
    })
    if (!ANY_REDIRECT.has(reply.statusCode ?? 0)) return { reply, url }
    reply.destroy()
    const next = reply.headers.location
    if (!next || !REDIRECTS.has(reply.statusCode ?? 0) || !URL.canParse(next, url))
      throw new RelayError('redirect')
    url = new URL(next, url)
  }
  throw new RelayError('redirect')
}

async function withinTime<T>(limits: RelayLimits, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const stop = new AbortController()
  let timer: NodeJS.Timeout | undefined
  const tooSlow = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new RelayError('too_slow'))
      stop.abort()
    }, limits.timeoutMs)
  })
  try {
    return await Promise.race([work(stop.signal), tooSlow])
  } catch (error) {
    if (error instanceof RelayError) throw error
    throw new RelayError(stop.signal.aborted ? 'too_slow' : 'unreachable')
  } finally {
    clearTimeout(timer)
  }
}

const typeOf = (reply: IncomingMessage) =>
  String(reply.headers['content-type'] ?? '')
    .split(';')[0]
    ?.trim()
    .toLowerCase()
const isPlain = (reply: IncomingMessage) => (reply.headers['content-encoding'] ?? 'identity') === 'identity'

export async function relayMcpCall(
  server: RemoteMcpServer,
  call: RelayCall,
  options: RelayOptions = {},
): Promise<RelayReply> {
  const limits = options.limits ?? RELAY_LIMITS
  return withinTime(limits, async (signal) => {
    const { reply } = await reach(
      server,
      {
        start: new URL(server.url),
        method: call.method,
        body: call.body,
        signal,
        headers: {
          accept: 'application/json, text/event-stream',
          ...(call.protocolVersion ? { 'mcp-protocol-version': call.protocolVersion } : {}),
        },
        ownHeaders: call.sessionId ? { 'mcp-session-id': call.sessionId } : {},
      },
      options,
    )
    try {
      const status = reply.statusCode ?? 0
      if (!PASSED_STATUS.has(status)) throw new RelayError('refused')
      const type = typeOf(reply)
      const events = type === 'text/event-stream'
      if (status === 200 && call.method === 'POST' && !events && type !== 'application/json')
        throw new RelayError('unreadable')
      if (!isPlain(reply)) throw new RelayError('unreadable')
      const text = await readReply(reply, limits.replyBytes, events ? idsOf(call.body) : null)
      const known = events || type === 'application/json'
      const mcpSession = reply.headers['mcp-session-id']
      return {
        status,
        body: known ? withoutSecrets(text, server) : '',
        contentType: known ? (type ?? null) : null,
        sessionId:
          typeof mcpSession === 'string' && /^[\x21-\x7e]{1,512}$/.test(mcpSession) ? mcpSession : null,
      }
    } finally {
      reply.destroy()
    }
  })
}

const slotOf = (index: number) => `{secret-${index}}`

const hiddenEndpoint = (target: string, server: RemoteMcpServer): string =>
  secretsOf(server).reduce((left, secret, index) => left.replaceAll(secret, slotOf(index)), target)

function endpointOf(hidden: string, server: RemoteMcpServer): URL {
  const target = secretsOf(server).reduce(
    (left, secret, index) => left.replaceAll(slotOf(index), secret),
    hidden,
  )
  const home = new URL(server.url)
  if (!target.startsWith('/') || !URL.canParse(target, home)) throw new RelayError('address')
  const url = new URL(target, home)
  if (url.origin !== home.origin) throw new RelayError('address')
  return url
}

export async function relayStreamMessage(
  server: RemoteMcpServer,
  { endpoint, body }: { endpoint: string; body: string },
  options: RelayOptions = {},
): Promise<void> {
  const start = endpointOf(endpoint, server)
  await withinTime(options.limits ?? RELAY_LIMITS, async (signal) => {
    const { reply } = await reach(
      server,
      { start, method: 'POST', body, signal, headers: { accept: 'application/json, text/event-stream' } },
      options,
    )
    reply.destroy()
    const status = reply.statusCode ?? 0
    if (status < 200 || status > 299) throw new RelayError('refused')
  })
}

function relayedEvent(event: string, server: RemoteMcpServer, from: URL): string {
  const lines = event.split(/\r?\n/)
  if (!lines.some((line) => /^event: ?endpoint$/.test(line))) return `${withoutSecrets(event, server)}\n\n`
  const data = lines
    .find((line) => line.startsWith('data:'))
    ?.slice(5)
    .trim()
  if (!data || !URL.canParse(data, from)) throw new RelayError('unreadable')
  const target = new URL(data, from)
  if (target.origin !== new URL(server.url).origin) throw new RelayError('redirect')
  const hidden = hiddenEndpoint(`${target.pathname}${target.search}`, server)
  return `event: endpoint\ndata: message?to=${encodeURIComponent(hidden)}\n\n`
}

export async function openMcpStream(
  server: RemoteMcpServer,
  { isOpen, onClose }: { isOpen: () => Promise<boolean>; onClose: () => void },
  options: RelayOptions = {},
): Promise<ReadableStream<Uint8Array>> {
  const limits = options.limits ?? RELAY_LIMITS
  const stop = new AbortController()
  const { reply, url } = await withinTime(limits, async (signal) => {
    signal.addEventListener('abort', () => stop.abort(), { once: true })
    const found = await reach(
      server,
      {
        start: new URL(server.url),
        method: 'GET',
        body: null,
        signal: stop.signal,
        headers: { accept: 'text/event-stream' },
      },
      options,
    )
    const readable =
      found.reply.statusCode === 200 && typeOf(found.reply) === 'text/event-stream' && isPlain(found.reply)
    if (readable) return found
    found.reply.destroy()
    throw new RelayError(found.reply.statusCode === 200 ? 'unreadable' : 'refused')
  })
  const encoder = new TextEncoder()
  let beat: NodeJS.Timeout | undefined
  let closed = false
  const close = () => {
    if (closed) return
    closed = true
    clearInterval(beat)
    stop.abort()
    reply.destroy()
    onClose()
  }
  return new ReadableStream<Uint8Array>({
    start(controller) {
      const end = () => {
        if (closed) return
        close()
        controller.close()
      }
      beat = setInterval(() => {
        isOpen().then(
          (open) => {
            if (!open) end()
            else if (!closed) controller.enqueue(encoder.encode(': open\n\n'))
          },
          () => end(),
        )
      }, limits.beatMs)
      const reader = new EventReader()
      let total = 0
      reply.on('data', (chunk: Buffer) => {
        if (closed) return
        total += chunk.length
        if (total > limits.streamBytes || reader.size + chunk.length > limits.replyBytes) return end()
        try {
          for (const whole of reader.add(chunk)) {
            if (whole.trim()) controller.enqueue(encoder.encode(relayedEvent(whole, server, url)))
          }
        } catch {
          end()
        }
      })
      reply.on('end', end)
      reply.on('error', end)
      reply.on('close', end)
    },
    cancel: close,
  })
}
