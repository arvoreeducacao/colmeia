import Anthropic from '@anthropic-ai/sdk'
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod'
import { z } from 'zod'
import { completedEntries } from './partial-json.js'

export const efforts = ['low', 'medium', 'high'] as const
export type Effort = (typeof efforts)[number]

export const fileMediaTypes = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'] as const
export type FileMediaType = (typeof fileMediaTypes)[number]

export type ModelFile = { mediaType: FileMediaType; data: string }

export type ModelCall<T> = {
  feature: string
  system: string
  prompt: string
  files?: readonly ModelFile[]
  schema: z.ZodType<T>
  effort?: Effort
  maxTokens?: number
  webSearches?: number
}

export type ChatTurn = { role: 'user' | 'assistant'; content: string }

export type StreamCall = {
  feature: string
  system: string
  messages: ChatTurn[]
  maxTokens?: number
  signal?: AbortSignal
}

export type EntryListener = (key: string, value: unknown) => void

export type ModelGateway = {
  generate<T>(call: ModelCall<T>): Promise<T>
  generateEntries?<T>(call: ModelCall<T>, onEntry: EntryListener): Promise<T>
  stream(call: StreamCall): AsyncIterable<string>
}

export class ModelGatewayError extends Error {
  constructor(
    readonly code: 'not_configured' | 'refused' | 'truncated' | 'invalid_output',
    message: string,
  ) {
    super(message)
    this.name = 'ModelGatewayError'
  }
}

const gatewayConfigSchema = z.object({
  apiKey: z.string().min(1),
  baseUrl: z.url().default('https://ai-gateway.vercel.sh'),
  model: z.string().min(1).default('anthropic/claude-opus-5.5'),
  voiceModel: z.string().min(1).default('anthropic/claude-haiku-5.5'),
})

export type GatewayConfig = z.infer<typeof gatewayConfigSchema>

export function loadGatewayConfig(env: NodeJS.ProcessEnv = process.env): GatewayConfig | undefined {
  if (!env.AI_GATEWAY_API_KEY) return undefined
  return gatewayConfigSchema.parse({
    apiKey: env.AI_GATEWAY_API_KEY,
    baseUrl: env.AI_GATEWAY_BASE_URL || undefined,
    model: env.AI_MODEL || undefined,
    voiceModel: env.AI_VOICE_MODEL || undefined,
  })
}

export function createModelGateway(
  config: GatewayConfig,
  options: { fetch?: typeof fetch } = {},
): ModelGateway {
  const client = new Anthropic({
    apiKey: null,
    authToken: config.apiKey,
    baseURL: config.baseUrl,
    fetch: options.fetch,
    maxRetries: 2,
  })
  const request = <T>(call: ModelCall<T>) => ({
    model: config.model,
    max_tokens: call.maxTokens ?? 16000,
    system: call.system,
    messages: [{ role: 'user' as const, content: userContent(call) }],
    output_config: { effort: call.effort ?? 'medium', format: zodOutputFormat(call.schema) },
    ...(call.webSearches
      ? {
          tools: [
            { type: 'web_search_20250305' as const, name: 'web_search' as const, max_uses: call.webSearches },
          ],
        }
      : {}),
  })
  return {
    async generate<T>(call: ModelCall<T>): Promise<T> {
      const response = await client.messages.create(request(call))
      return finish(call, response)
    },
    async generateEntries<T>(call: ModelCall<T>, onEntry: EntryListener): Promise<T> {
      const base = request(call)
      const { type, schema } = base.output_config.format
      const stream = client.messages.stream({
        ...base,
        output_config: { ...base.output_config, format: { type, schema } },
      })
      let text = ''
      let sent = 0
      let stopReason: string | null = null
      for await (const event of stream) {
        if (event.type === 'message_delta') stopReason = event.delta.stop_reason ?? stopReason
        if (event.type !== 'content_block_delta' || event.delta.type !== 'text_delta') continue
        text += event.delta.text
        const entries = completedEntries(text)
        for (const [key, value] of entries.slice(sent)) onEntry(key, value)
        sent = Math.max(sent, entries.length)
      }
      const output = finish(call, { stop_reason: stopReason, content: [{ type: 'text', text }] })
      const entries = Object.entries(output as Record<string, unknown>)
      for (const [key, value] of entries.slice(sent)) onEntry(key, value)
      return output
    },
    async *stream(call: StreamCall): AsyncIterable<string> {
      const stream = client.messages.stream(
        {
          model: config.voiceModel,
          max_tokens: call.maxTokens ?? 400,
          thinking: { type: 'disabled' },
          output_config: { effort: 'low' },
          system: call.system,
          messages: call.messages,
        },
        { signal: call.signal },
      )
      let spoke = false
      for await (const event of stream) {
        if (event.type === 'content_block_delta' && event.delta.type === 'text_delta' && event.delta.text) {
          spoke = true
          yield event.delta.text
        }
      }
      if (!spoke) {
        const { stop_reason: stopReason } = await stream.finalMessage()
        throw new ModelGatewayError(
          stopReason === 'refusal' ? 'refused' : 'truncated',
          `${call.feature}: the model said nothing (${stopReason ?? 'unknown'})`,
        )
      }
    },
  }
}

function finish<T>(
  call: ModelCall<T>,
  response: { stop_reason: string | null; content: { type: string; text?: string }[] },
): T {
  if (response.stop_reason === 'refusal') {
    throw new ModelGatewayError('refused', `${call.feature}: the model declined the request`)
  }
  if (response.stop_reason === 'max_tokens') {
    throw new ModelGatewayError('truncated', `${call.feature}: the answer hit the token limit`)
  }
  const texts = response.content.flatMap((block) => (block.type === 'text' && block.text ? [block.text] : []))
  const whole = parseJson(texts.join(''))
  const parsed = call.schema.safeParse(whole === undefined ? parseJson(texts.at(-1) ?? '') : whole)
  if (!parsed.success) {
    throw new ModelGatewayError('invalid_output', `${call.feature}: the answer does not match the schema`)
  }
  return parsed.data
}

function userContent(call: ModelCall<unknown>): string | Anthropic.ContentBlockParam[] {
  if (!call.files?.length) return call.prompt
  return [
    ...call.files.map(
      (file): Anthropic.ContentBlockParam =>
        file.mediaType === 'application/pdf'
          ? { type: 'document', source: { type: 'base64', media_type: file.mediaType, data: file.data } }
          : { type: 'image', source: { type: 'base64', media_type: file.mediaType, data: file.data } },
    ),
    { type: 'text', text: call.prompt },
  ]
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

export function createUnconfiguredGateway(): ModelGateway {
  const fail = (feature: string) =>
    new ModelGatewayError('not_configured', `${feature}: AI_GATEWAY_API_KEY is not set`)
  return {
    async generate(call) {
      throw fail(call.feature)
    },
    stream(call) {
      return {
        [Symbol.asyncIterator]: () => ({ next: () => Promise.reject(fail(call.feature)) }),
      }
    },
  }
}
