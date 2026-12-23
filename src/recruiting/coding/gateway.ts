import { createHash } from 'node:crypto'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { AGENT_HEADER, agentKeyOf } from './agents.js'
import type { CodingLocale } from './locale.js'
import { openMcpStream, RELAY_LIMITS, RelayError, relayMcpCall, relayStreamMessage } from './mcp-relay.js'
import type { RemoteMcpServer } from './mcp-servers.js'
import type { AiCallInput, CodingSession, CodingStore } from './store.js'

export type Usage = {
  input_tokens?: number
  output_tokens?: number
  cache_read_input_tokens?: number
  cache_creation_input_tokens?: number
  server_tool_use?: { web_search_requests?: number } | null
}

type Price = { input: number; output: number }

const PRICES: [RegExp, Price][] = [
  [/haiku/i, { input: 1, output: 5 }],
  [/sonnet/i, { input: 3, output: 15 }],
  [/opus/i, { input: 5, output: 25 }],
]
const FALLBACK_PRICE: Price = { input: 5, output: 25 }
const MAX_OUTPUT_TOKENS = 32_000
const MIN_OUTPUT_TOKENS = 1_024
const MAX_INFLIGHT = 8
const WEB_SEARCH_USD = 0.01
const MAX_WEB_SEARCHES = 8
const MAX_THINKING_TOKENS = 16_000
const MIN_THINKING_TOKENS = 1_024
const EFFORTS = ['low', 'medium', 'high']
const MAX_EFFORT = 'high'
const PREMIUM_BETAS = /context-1m|fast-mode/i
const DEADLINE_GRACE_MS = 60_000
const KEPT_USAGES = 500

export const keyHash = (key: string) => `coding:${createHash('sha256').update(key).digest('hex')}`

export function priceOf(model: string): Price {
  return PRICES.find(([pattern]) => pattern.test(model))?.[1] ?? FALLBACK_PRICE
}

export function costOf(model: string, usage: Usage): number {
  const price = priceOf(model)
  const input =
    (usage.input_tokens ?? 0) +
    (usage.cache_read_input_tokens ?? 0) * 0.1 +
    (usage.cache_creation_input_tokens ?? 0) * 1.25
  const searches = (usage.server_tool_use?.web_search_requests ?? 0) * WEB_SEARCH_USD
  return (input * price.input + (usage.output_tokens ?? 0) * price.output) / 1_000_000 + searches
}

export function estimateInputTokens(raw: string): number {
  return Math.ceil(Buffer.byteLength(raw, 'utf8') / 3)
}

export function outputAllowance(left: number, inputTokens: number, model: string): number {
  const price = priceOf(model)
  const afterInput = left - (inputTokens * price.input * 1.25) / 1_000_000
  return afterInput <= 0 ? 0 : Math.floor((afterInput * 1_000_000) / price.output)
}

export function filterBetas(header: string | undefined): string | null {
  if (!header) return null
  const kept = header
    .split(',')
    .map((beta) => beta.trim())
    .filter((beta) => beta && !PREMIUM_BETAS.test(beta))
  return kept.length ? kept.join(',') : null
}

type Body = Record<string, unknown> & {
  max_tokens?: unknown
  stream?: unknown
  messages?: { role?: string; content?: unknown }[]
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export function boundReasoning(body: Body, maxTokens: number): Body {
  const next = { ...body }
  if (isRecord(next.output_config) && 'effort' in next.output_config) {
    const { effort } = next.output_config
    const kept = typeof effort === 'string' && EFFORTS.includes(effort) ? effort : MAX_EFFORT
    next.output_config = { ...next.output_config, effort: kept }
  }
  if (isRecord(next.thinking) && typeof next.thinking.budget_tokens === 'number') {
    const room = Math.min(MAX_THINKING_TOKENS, maxTokens - 1)
    if (room < MIN_THINKING_TOKENS) delete next.thinking
    else {
      const asked = Math.floor(next.thinking.budget_tokens)
      next.thinking = {
        ...next.thinking,
        budget_tokens: Math.max(MIN_THINKING_TOKENS, Math.min(asked, room)),
      }
    }
  }
  return next
}

const isWebSearch = (tool: unknown): tool is Body =>
  isRecord(tool) && typeof tool.type === 'string' && tool.type.startsWith('web_search_')

export function boundWebSearches(body: Body, left: number): Body {
  if (!Array.isArray(body.tools)) return body
  const room = Math.max(1, Math.min(MAX_WEB_SEARCHES, Math.floor(left / WEB_SEARCH_USD)))
  const first = body.tools.findIndex(isWebSearch)
  return {
    ...body,
    tools: body.tools.flatMap((tool: unknown, index: number) => {
      if (!isWebSearch(tool)) return [tool]
      if (index !== first) return []
      const asked = typeof tool.max_uses === 'number' && tool.max_uses >= 1 ? Math.floor(tool.max_uses) : room
      return [{ ...tool, max_uses: Math.min(asked, room) }]
    }),
  }
}

const TOOL_LOADED = 'Tool loaded.'

const typedByPerson = (text: string) =>
  text
    .replace(/<command-message>([^<]*)<\/command-message>\s*(?=<command-name>\/?\1<\/command-name>)/g, '')
    .replace(/<bash-input>\s*([\s\S]*?)\s*<\/bash-input>/g, '! $1\n')
    .replace(/<command-name>\s*([\s\S]*?)\s*<\/command-name>/g, '$1 ')
    .replace(/<\/?(?:command-args|command-message|bash-stdout|bash-stderr|local-command-stdout)>/g, '')
    .trim()

export function lastUserText(body: Body): string | null {
  const last = [...(Array.isArray(body.messages) ? body.messages : [])]
    .reverse()
    .find((m) => m?.role === 'user')
  if (!last) return null
  if (typeof last.content === 'string') return typedByPerson(last.content).slice(0, 20_000)
  if (!Array.isArray(last.content)) return null
  const texts = last.content
    .filter(
      (block): block is { type: 'text'; text: string } =>
        block?.type === 'text' && typeof block.text === 'string',
    )
    .map((block) => block.text.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, ''))
    .map(typedByPerson)
    .filter((text) => text && text !== TOOL_LOADED)
  if (texts.length) return texts.join('\n').slice(0, 20_000)
  const results = last.content.filter((block) => block?.type === 'tool_result').length
  return results ? `[${results} tool result(s)]` : null
}

type Collected = {
  text: string
  tools: string[]
  usage: Usage
  complete: boolean
  streamedChars: number
  searches?: number
}

export function meterStream(
  upstream: ReadableStream<Uint8Array>,
  onDone: (collected: Collected) => Promise<void>,
): ReadableStream<Uint8Array> {
  const decoder = new TextDecoder()
  const reader = upstream.getReader()
  const collected: Collected = { text: '', tools: [], usage: {}, complete: false, streamedChars: 0 }
  let buffer = ''
  let settled = false
  const settle = () => {
    if (settled) return
    settled = true
    onDone(collected).catch((error) => console.error('coding gateway record failed', error))
  }
  const handle = (line: string) => {
    if (!line.startsWith('data:')) return
    try {
      const event = JSON.parse(line.slice(5).trim())
      if (event.type === 'message_start') collected.usage = { ...event.message?.usage }
      else if (event.type === 'content_block_start' && event.content_block?.type === 'tool_use') {
        collected.tools.push(String(event.content_block.name))
      } else if (
        event.type === 'content_block_start' &&
        event.content_block?.type === 'server_tool_use' &&
        event.content_block.name === 'web_search'
      ) {
        collected.searches = (collected.searches ?? 0) + 1
      } else if (event.type === 'content_block_delta') {
        const delta = event.delta ?? {}
        const piece = String(delta.text ?? delta.partial_json ?? delta.thinking ?? '')
        collected.streamedChars += piece.length
        if (delta.type === 'text_delta' && collected.text.length < 20_000) collected.text += piece
      } else if (event.type === 'message_delta' && event.usage) {
        collected.usage = { ...collected.usage, ...event.usage }
      } else if (event.type === 'message_stop') collected.complete = true
    } catch {}
  }
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done, value } = await reader.read()
        if (done) {
          if (buffer) handle(buffer)
          settle()
          controller.close()
          return
        }
        controller.enqueue(value)
        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split('\n')
        buffer = lines.pop() ?? ''
        lines.forEach(handle)
      } catch (error) {
        settle()
        controller.error(error)
      }
    },
    async cancel() {
      settle()
      await reader.cancel().catch(() => undefined)
    },
  })
}

function anthropicError(status: number, message: string) {
  const type =
    status === 429 ? 'rate_limit_error' : status === 401 ? 'authentication_error' : 'permission_error'
  return Response.json({ type: 'error', error: { type, message } }, { status })
}

export type SandboxGatewayDeps = {
  store: CodingStore
  modelOf: (session: CodingSession) => Promise<string>
  upstream: { baseUrl: string; apiKey: string } | null
  now: () => Date
  fetch?: typeof fetch
  mcpServerOf?: (session: CodingSession, name: string) => Promise<RemoteMcpServer | null>
  relayMcp?: typeof relayMcpCall
  openStream?: typeof openMcpStream
  relayMessage?: typeof relayStreamMessage
}

const textIn = (locale: CodingLocale, pt: string, en: string) => (locale === 'en' ? en : pt)

export function createSandboxGatewayRoutes(deps: SandboxGatewayDeps): Hono {
  const fetcher = deps.fetch ?? fetch
  const inflight = new Map<string, number>()
  const api = new Hono()
  api.use('*', bodyLimit({ maxSize: 32 * 1024 * 1024 }))

  const sessionOf = async (headers: Headers) => {
    const key = headers.get('x-api-key') ?? headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1]
    if (!key) return { error: anthropicError(401, 'Chave ausente.') }
    const session = await deps.store.sessionByKeyHash(keyHash(key))
    if (!session) return { error: anthropicError(401, 'Chave desconhecida.') }
    if (session.status !== 'running')
      return {
        error: anthropicError(
          403,
          textIn(session.locale, 'A entrevista não está em andamento.', 'The interview is not in progress.'),
        ),
      }
    if (Date.parse(session.deadlineAt) + DEADLINE_GRACE_MS <= deps.now().getTime()) {
      return {
        error: anthropicError(
          403,
          textIn(session.locale, 'O tempo da entrevista acabou.', 'The interview time is over.'),
        ),
      }
    }
    return { session }
  }

  const admit = async (headers: Headers) => {
    const known = await sessionOf(headers)
    if (known.error) return { error: known.error }
    const { session } = known
    if (session.aiCutAt)
      return {
        error: anthropicError(
          403,
          textIn(
            session.locale,
            'O time desligou a IA nesta entrevista.',
            'The team turned the AI off for this interview.',
          ),
        ),
      }
    if (session.spentUsd >= session.budgetUsd) {
      return {
        error: anthropicError(
          429,
          textIn(
            session.locale,
            'A cota de IA desta entrevista acabou.',
            'The AI budget of this interview is used up.',
          ),
        ),
      }
    }
    const [monthSpent, kit] = await Promise.all([deps.store.spentThisMonth(deps.now()), deps.store.prepKit()])
    if (monthSpent >= kit.monthlyAiUsd)
      return {
        error: anthropicError(
          429,
          textIn(
            session.locale,
            'O limite de IA do mês acabou. Avise o time.',
            'The AI limit for this month is used up. Tell the team.',
          ),
        ),
      }
    if (!deps.upstream)
      return {
        error: anthropicError(
          503,
          textIn(session.locale, 'A IA não está configurada.', 'The AI is not set up.'),
        ),
      }
    return { session, upstream: deps.upstream }
  }

  const upstreamHeaders = (headers: Headers, apiKey: string) => {
    const out = new Headers({
      authorization: `Bearer ${apiKey}`,
      'content-type': 'application/json',
      'anthropic-version': headers.get('anthropic-version') ?? '2023-06-01',
    })
    const betas = filterBetas(headers.get('anthropic-beta') ?? undefined)
    if (betas) out.set('anthropic-beta', betas)
    return out
  }

  api.post('/v1/messages/count_tokens', async (c) => {
    const admitted = await admit(c.req.raw.headers)
    if (admitted.error) return admitted.error
    const body = (await c.req.json().catch(() => null)) as Body | null
    if (!body || typeof body !== 'object' || Array.isArray(body))
      return anthropicError(400, textIn(admitted.session.locale, 'Corpo inválido.', 'Invalid body.'))
    body.model = await deps.modelOf(admitted.session)
    const response = await fetcher(`${admitted.upstream.baseUrl}/v1/messages/count_tokens`, {
      method: 'POST',
      headers: upstreamHeaders(c.req.raw.headers, admitted.upstream.apiKey),
      body: JSON.stringify(body),
    }).catch(() => null)
    if (!response)
      return anthropicError(
        502,
        textIn(admitted.session.locale, 'A IA não respondeu.', 'The AI did not answer.'),
      )
    return new Response(await response.text(), {
      status: response.status,
      headers: { 'content-type': 'application/json' },
    })
  })

  api.post('/v1/messages', async (c) => {
    const admitted = await admit(c.req.raw.headers)
    if (admitted.error) return admitted.error
    const { session, upstream } = admitted
    const raw = await c.req.text()
    let body: Body
    try {
      body = JSON.parse(raw)
    } catch {
      return anthropicError(400, textIn(session.locale, 'Corpo inválido.', 'Invalid body.'))
    }
    if (!body || typeof body !== 'object' || Array.isArray(body))
      return anthropicError(400, textIn(session.locale, 'Corpo inválido.', 'Invalid body.'))
    const running = inflight.get(session.id) ?? 0
    if (running >= MAX_INFLIGHT)
      return anthropicError(
        429,
        textIn(
          session.locale,
          'Muitas chamadas de IA ao mesmo tempo.',
          'Too many AI calls at the same time.',
        ),
      )
    const model = await deps.modelOf(session)
    const inputTokens = estimateInputTokens(raw)
    const allowance = outputAllowance(session.budgetUsd - session.spentUsd, inputTokens, model)
    const requested =
      typeof body.max_tokens === 'number' && body.max_tokens > 0
        ? Math.floor(body.max_tokens)
        : MAX_OUTPUT_TOKENS
    if (allowance < Math.min(requested, MIN_OUTPUT_TOKENS)) {
      return anthropicError(
        429,
        textIn(
          session.locale,
          'A cota de IA desta entrevista não cobre esta chamada.',
          'The AI budget of this interview does not cover this call.',
        ),
      )
    }
    const { service_tier: _tier, speed: _speed, ...asked } = body
    const rest = boundWebSearches(asked, session.budgetUsd - session.spentUsd)
    const maxTokens = Math.max(1, Math.min(requested, MAX_OUTPUT_TOKENS, allowance))
    const forwarded = { ...boundReasoning(rest, maxTokens), model, max_tokens: maxTokens }
    inflight.set(session.id, running + 1)
    let released = false
    const release = () => {
      if (released) return
      released = true
      const left = (inflight.get(session.id) ?? 1) - 1
      if (left <= 0) inflight.delete(session.id)
      else inflight.set(session.id, left)
    }
    const record = async (
      status: number,
      collected: Omit<Collected, 'complete' | 'streamedChars'>,
      complete = true,
      chars = 0,
    ) => {
      const usage = { ...collected.usage }
      if (usage.input_tokens === undefined) usage.input_tokens = inputTokens
      if (!complete) {
        usage.output_tokens = Math.max(usage.output_tokens ?? 0, Math.ceil(chars / 3))
        const counted = usage.server_tool_use?.web_search_requests ?? 0
        usage.server_tool_use = { web_search_requests: Math.max(counted, collected.searches ?? 0) }
      }
      const call: AiCallInput = {
        agent: agentKeyOf(c.req.header(AGENT_HEADER)),
        model,
        prompt: lastUserText(body),
        response: collected.text.slice(0, 20_000) || null,
        tools: collected.tools.slice(0, 50),
        inputTokens:
          (usage.input_tokens ?? 0) +
          (usage.cache_read_input_tokens ?? 0) +
          (usage.cache_creation_input_tokens ?? 0),
        outputTokens: usage.output_tokens ?? 0,
        costUsd: Math.round(costOf(model, usage) * 10_000) / 10_000,
        status,
      }
      try {
        await deps.store.logAiCall(session, call)
      } finally {
        release()
      }
    }
    let response: Response
    try {
      response = await fetcher(`${upstream.baseUrl}/v1/messages`, {
        method: 'POST',
        headers: upstreamHeaders(c.req.raw.headers, upstream.apiKey),
        body: JSON.stringify(forwarded),
      })
    } catch {
      release()
      return anthropicError(502, textIn(session.locale, 'A IA não respondeu.', 'The AI did not answer.'))
    }
    const contentType = response.headers.get('content-type') ?? 'application/json'
    if (forwarded.stream === true && response.ok && response.body) {
      const metered = meterStream(response.body, (collected) =>
        record(
          collected.complete ? response.status : 499,
          collected,
          collected.complete,
          collected.streamedChars,
        ),
      )
      return new Response(metered, { status: response.status, headers: { 'content-type': contentType } })
    }
    const text = await response.text().catch(() => '')
    let collected: Omit<Collected, 'complete' | 'streamedChars'> = { text: '', tools: [], usage: {} }
    try {
      const message = JSON.parse(text) as {
        content?: { type: string; text?: string; name?: string }[]
        usage?: Usage
      }
      collected = {
        text: (message.content ?? []).flatMap((b) => (b.type === 'text' ? [b.text ?? ''] : [])).join(''),
        tools: (message.content ?? []).flatMap((b) => (b.type === 'tool_use' ? [b.name ?? 'tool'] : [])),
        usage: response.ok ? (message.usage ?? {}) : { input_tokens: 0, output_tokens: 0 },
      }
    } catch {
      collected.usage = { input_tokens: 0, output_tokens: 0 }
    }
    await record(response.status, collected)
    return new Response(text, { status: response.status, headers: { 'content-type': contentType } })
  })
  const calls = new Map<string, { made: number; open: number; streams: number }>()
  const usageOf = (id: string) => {
    const usage = calls.get(id) ?? { made: 0, open: 0, streams: 0 }
    calls.delete(id)
    calls.set(id, usage)
    const oldest = calls.keys().next().value
    if (calls.size > KEPT_USAGES && oldest) calls.delete(oldest)
    return usage
  }

  api.on(['POST', 'DELETE'], '/mcp/:name', async (c) => {
    const known = await sessionOf(c.req.raw.headers)
    if (known.error) return known.error
    const { session } = known
    const server = await deps.mcpServerOf?.(session, c.req.param('name'))
    if (!server) return c.json({ error: 'not_found' }, 404)
    const method = c.req.method === 'DELETE' ? 'DELETE' : 'POST'
    const body = method === 'POST' ? await c.req.text() : null
    if (body !== null && Buffer.byteLength(body, 'utf8') > RELAY_LIMITS.requestBytes)
      return c.json({ error: 'too_large' }, 413)
    let id: string | number | null = null
    if (body !== null) {
      let message: unknown
      try {
        message = JSON.parse(body)
      } catch {
        return c.json({ error: 'invalid_body' }, 400)
      }
      if (typeof message !== 'object' || message === null) return c.json({ error: 'invalid_body' }, 400)
      if ('id' in message && (typeof message.id === 'string' || typeof message.id === 'number'))
        id = message.id
    }
    const failed = (text: string) =>
      id === null
        ? c.json({ error: text }, 502)
        : c.json({ jsonrpc: '2.0', id, error: { code: -32_000, message: text } })
    const usage = usageOf(session.id)
    if (usage.made >= RELAY_LIMITS.calls) return failed('This interview reached its limit of MCP calls.')
    if (usage.open >= RELAY_LIMITS.atOnce) return failed('Too many MCP calls at the same time.')
    usage.made += 1
    usage.open += 1
    try {
      const reply = await (deps.relayMcp ?? relayMcpCall)(server, {
        method,
        body,
        sessionId: c.req.header('mcp-session-id') ?? null,
        protocolVersion: c.req.header('mcp-protocol-version') ?? null,
      })
      const headers = new Headers({ 'cache-control': 'no-store' })
      if (reply.contentType) headers.set('content-type', reply.contentType)
      if (reply.sessionId) headers.set('mcp-session-id', reply.sessionId)
      return new Response(reply.body || null, { status: reply.status, headers })
    } catch (error) {
      if (!(error instanceof RelayError)) throw error
      console.warn(`coding mcp relay: ${error.code} (session ${session.id})`)
      return failed(error.message)
    } finally {
      usage.open -= 1
    }
  })
  api.get('/mcp/:name', (c) => c.body(null, 405, { allow: 'POST, DELETE' }))

  const streamServer = async (headers: Headers, name: string) => {
    const known = await sessionOf(headers)
    if (known.error) return { error: known.error }
    const server = await deps.mcpServerOf?.(known.session, name)
    if (server?.transport !== 'sse') return { error: Response.json({ error: 'not_found' }, { status: 404 }) }
    return { session: known.session, server }
  }

  api.get('/mcp/:name/sse', async (c) => {
    const known = await streamServer(c.req.raw.headers, c.req.param('name'))
    if (known.error) return known.error
    const { session, server } = known
    const usage = usageOf(session.id)
    if (usage.made >= RELAY_LIMITS.calls || usage.streams >= RELAY_LIMITS.streams)
      return c.json({ error: 'too_many' }, 429)
    usage.made += 1
    usage.streams += 1
    const headers = c.req.raw.headers
    try {
      const events = await (deps.openStream ?? openMcpStream)(server, {
        isOpen: async () => !(await sessionOf(headers)).error,
        onClose: () => {
          usage.streams -= 1
        },
      })
      return new Response(events, {
        headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store' },
      })
    } catch (error) {
      usage.streams -= 1
      if (!(error instanceof RelayError)) throw error
      console.warn(`coding mcp relay: ${error.code} (session ${session.id})`)
      return c.json({ error: error.message }, 502)
    }
  })

  api.post('/mcp/:name/message', async (c) => {
    const known = await streamServer(c.req.raw.headers, c.req.param('name'))
    if (known.error) return known.error
    const { session, server } = known
    const body = await c.req.text()
    if (Buffer.byteLength(body, 'utf8') > RELAY_LIMITS.requestBytes)
      return c.json({ error: 'too_large' }, 413)
    const usage = usageOf(session.id)
    if (usage.made >= RELAY_LIMITS.calls || usage.open >= RELAY_LIMITS.atOnce)
      return c.json({ error: 'too_many' }, 429)
    usage.made += 1
    usage.open += 1
    try {
      await (deps.relayMessage ?? relayStreamMessage)(server, { endpoint: c.req.query('to') ?? '', body })
      return c.body(null, 202)
    } catch (error) {
      if (!(error instanceof RelayError)) throw error
      console.warn(`coding mcp relay: ${error.code} (session ${session.id})`)
      return c.json({ error: error.message }, 502)
    } finally {
      usage.open -= 1
    }
  })
  api.all('*', (c) => c.json({ error: 'not_found' }, 404))
  return api
}
