import Anthropic from '@anthropic-ai/sdk'
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod'
import { z } from 'zod'
import { completedEntries } from './partial-json.js'

export const efforts = ['low', 'medium', 'high'] as const
export type Effort = (typeof efforts)[number]

export const fileMediaTypes = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'] as const
export type FileMediaType = (typeof fileMediaTypes)[number]

export type ModelFile = { mediaType: FileMediaType; data: string }

export const tiers = ['light', 'standard', 'deep'] as const
export type Tier = (typeof tiers)[number]

export type WebResult = { url: string; title: string; age: string | null }

export type ModelCall<T> = {
  feature: string
  tier?: Tier
  system: string
  prompt: string
  files?: readonly ModelFile[]
  schema: z.ZodType<T>
  effort?: Effort
  maxTokens?: number
  webSearches?: number
  onWebResults?: (results: WebResult[]) => void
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
  standardModel: z.string().min(1).default('anthropic/claude-sonnet-5.5'),
  lightModel: z.string().min(1).default('anthropic/claude-haiku-5.5'),
  voiceModel: z.string().min(1).default('anthropic/claude-haiku-5.5'),
})

export type GatewayConfig = z.infer<typeof gatewayConfigSchema>

export function loadGatewayConfig(env: NodeJS.ProcessEnv = process.env): GatewayConfig | undefined {
  if (!env.AI_GATEWAY_API_KEY) return undefined
  return gatewayConfigSchema.parse({
    apiKey: env.AI_GATEWAY_API_KEY,
    baseUrl: env.AI_GATEWAY_BASE_URL || undefined,
    model: env.AI_MODEL || undefined,
    standardModel: env.AI_STANDARD_MODEL || undefined,
    lightModel: env.AI_LIGHT_MODEL || undefined,
    voiceModel: env.AI_VOICE_MODEL || undefined,
  })
}

const featureTiers: Record<string, Tier> = {
  'slack.request_kind': 'light',
  'feedback.intent': 'light',
  flow_slack_person: 'light',
  'pulse.converse': 'light',
  'memory.check_note': 'light',
  'memory.read_preference': 'light',
  'pulse.read_themes': 'light',
  'pulse.slack_climate': 'light',
  'pulse.climate_signals': 'light',
  conversations_read_climate: 'light',
  conversations_read_chat_feedback: 'light',
  conversations_suggest_feedback: 'light',
  onboarding_checkin_reading: 'light',
  onboarding_survey_themes: 'light',
  security_assistant: 'light',
  employer_brand_search: 'standard',
  employer_brand_themes: 'standard',
  flow_plan: 'standard',
  flow_template_suggestions: 'standard',
  conversations_read_meeting: 'standard',
  conversations_check_feedback: 'standard',
  conversations_draft_rubric: 'standard',
  'feedback.shape_sbi': 'standard',
  'pulse.write_question': 'standard',
  'pulse.propose_survey': 'standard',
  'policies-notice': 'standard',
  'policies-section': 'standard',
  'policies-answer': 'standard',
  offboarding_conversation: 'standard',
  offboarding_exit: 'standard',
  offboarding_files: 'light',
  admission_record: 'standard',
  admission_documents_feedback: 'standard',
  admission_document_check: 'standard',
  admission_conversation: 'standard',
  'recruiting.stranger_reply': 'light',
  probation_reading: 'standard',
  standout_reading: 'standard',
  'recruiting.conversation': 'standard',
  'recruiting.opening_request': 'standard',
  'recruiting.opening_intake': 'standard',
  'recruiting.sourcing_reply': 'standard',
  'recruiting.sourcing_outreach': 'standard',
  'recruiting.rejection_feedback': 'standard',
  'recruiting.exercise_reply': 'standard',
}

export function tierOf(call: Pick<ModelCall<unknown>, 'feature' | 'tier'>): Tier {
  return call.tier ?? featureTiers[call.feature] ?? 'deep'
}

export function modelOf(config: GatewayConfig, tier: Tier): string {
  if (tier === 'light') return config.lightModel
  if (tier === 'standard') return config.standardModel
  return config.model
}

export type ModelUsage = {
  feature: string
  model: string
  inputTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
  outputTokens: number
}

type UsageLike = {
  input_tokens?: number | null
  output_tokens?: number | null
  cache_read_input_tokens?: number | null
  cache_creation_input_tokens?: number | null
}

const logUsage = (usage: ModelUsage) => console.info(JSON.stringify({ event: 'model_usage', ...usage }))

export function createModelGateway(
  config: GatewayConfig,
  options: { fetch?: typeof fetch; onUsage?: (usage: ModelUsage) => void } = {},
): ModelGateway {
  const onUsage = options.onUsage ?? logUsage
  const report = (feature: string, model: string, usage: UsageLike | undefined) => {
    if (!usage) return
    onUsage({
      feature,
      model,
      inputTokens: usage.input_tokens ?? 0,
      cacheReadTokens: usage.cache_read_input_tokens ?? 0,
      cacheWriteTokens: usage.cache_creation_input_tokens ?? 0,
      outputTokens: usage.output_tokens ?? 0,
    })
  }
  const client = new Anthropic({
    apiKey: null,
    authToken: config.apiKey,
    baseURL: config.baseUrl,
    fetch: options.fetch,
    maxRetries: 2,
  })
  const request = <T>(call: ModelCall<T>) => ({
    model: modelOf(config, tierOf(call)),
    max_tokens: call.maxTokens ?? 16000,
    system: [{ type: 'text' as const, text: call.system, cache_control: { type: 'ephemeral' as const } }],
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
      const body = request(call)
      const response = await client.messages.create(body)
      report(call.feature, body.model, response.usage)
      call.onWebResults?.(webResults(response.content))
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
      report(call.feature, base.model, (await stream.finalMessage()).usage)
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

const webResultSchema = z.object({
  type: z.literal('web_search_result'),
  url: z.string(),
  title: z.string(),
  page_age: z.string().nullish(),
})

function webResults(content: readonly { type: string; content?: unknown }[]): WebResult[] {
  return content.flatMap((block) => {
    if (block.type !== 'web_search_tool_result' || !Array.isArray(block.content)) return []
    return block.content.flatMap((entry) => {
      const result = webResultSchema.safeParse(entry)
      return result.success
        ? [{ url: result.data.url, title: result.data.title, age: result.data.page_age ?? null }]
        : []
    })
  })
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
