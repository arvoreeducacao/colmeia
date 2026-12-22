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

function answers(events: string, waiting: Set<unknown>): boolean {
  if (!waiting.size) return false
  const left = new Set(waiting)
  for (const event of events.split(/\r?\n\r?\n/).slice(0, -1)) {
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
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of reply as AsyncIterable<Buffer>) {
    size += chunk.length
    if (size > limit) throw new RelayError('too_large')
    chunks.push(chunk)
    if (waiting && chunk.includes('\n') && answers(Buffer.concat(chunks).toString('utf8'), waiting)) break
  }
  return Buffer.concat(chunks).toString('utf8')
}

const secretsOf = (server: RemoteMcpServer): string[] => {
  const url = new URL(server.url)
  return [
    ...Object.values(server.headers).flatMap((value) => [value, value.replace(/^\S+\s+/, '')]),
    ...url.searchParams.values(),
    `${url.pathname}${url.search}`,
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

const PASSED_STATUS = new Set([200, 202, 204, 400, 404, 405])
const REDIRECTS = new Set([307, 308])
const ANY_REDIRECT = new Set([301, 302, 303, 307, 308])

export async function relayMcpCall(
  server: RemoteMcpServer,
  call: RelayCall,
  {
    resolve = resolveIpv4,
    send = sendPinned,
    limits = RELAY_LIMITS,
  }: { resolve?: Resolve; send?: Send; limits?: RelayLimits } = {},
): Promise<RelayReply> {
  const signal = AbortSignal.timeout(limits.timeoutMs)
  const tooSlow = new Promise<never>((_, reject) => {
    signal.addEventListener('abort', () => reject(new RelayError('too_slow')), { once: true })
  })
  const home = new URL(server.url)

  const run = async (): Promise<RelayReply> => {
    let url = home
    for (let hop = 0; hop <= limits.redirects; hop += 1) {
      const address = await publicAddressOf(url, resolve)
      if (!address) throw new RelayError(hop ? 'redirect' : 'address')
      const own = url.origin === home.origin
      const reply = await send(url, address, {
        method: call.method,
        body: call.body,
        signal,
        headers: {
          ...(own ? server.headers : {}),
          accept: 'application/json, text/event-stream',
          'accept-encoding': 'identity',
          'user-agent': 'mcp-relay',
          ...(call.body === null
            ? {}
            : {
                'content-type': 'application/json',
                'content-length': String(Buffer.byteLength(call.body, 'utf8')),
              }),
          ...(call.protocolVersion ? { 'mcp-protocol-version': call.protocolVersion } : {}),
          ...(own && call.sessionId ? { 'mcp-session-id': call.sessionId } : {}),
        },
      })
      try {
        const status = reply.statusCode ?? 0
        if (ANY_REDIRECT.has(status)) {
          const next = reply.headers.location
          if (!next || !REDIRECTS.has(status) || !URL.canParse(next, url)) throw new RelayError('redirect')
          url = new URL(next, url)
          continue
        }
        if (!PASSED_STATUS.has(status)) throw new RelayError('refused')
        const type = String(reply.headers['content-type'] ?? '')
          .split(';')[0]
          ?.trim()
          .toLowerCase()
        const events = type === 'text/event-stream'
        if (status === 200 && call.method === 'POST' && !events && type !== 'application/json')
          throw new RelayError('unreadable')
        if ((reply.headers['content-encoding'] ?? 'identity') !== 'identity')
          throw new RelayError('unreadable')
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
    }
    throw new RelayError('redirect')
  }

  try {
    return await Promise.race([run(), tooSlow])
  } catch (error) {
    if (error instanceof RelayError) throw error
    throw new RelayError(signal.aborted ? 'too_slow' : 'unreachable')
  }
}
