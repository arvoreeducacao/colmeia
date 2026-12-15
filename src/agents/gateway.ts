import Anthropic from '@anthropic-ai/sdk'
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod'
import { z } from 'zod'

export const efforts = ['low', 'medium', 'high'] as const
export type Effort = (typeof efforts)[number]

export type ModelCall<T> = {
  feature: string
  system: string
  prompt: string
  schema: z.ZodType<T>
  effort?: Effort
  maxTokens?: number
}

export type ModelGateway = {
  generate<T>(call: ModelCall<T>): Promise<T>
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
})

export type GatewayConfig = z.infer<typeof gatewayConfigSchema>

export function loadGatewayConfig(env: NodeJS.ProcessEnv = process.env): GatewayConfig | undefined {
  if (!env.AI_GATEWAY_API_KEY) return undefined
  return gatewayConfigSchema.parse({
    apiKey: env.AI_GATEWAY_API_KEY,
    baseUrl: env.AI_GATEWAY_BASE_URL || undefined,
    model: env.AI_MODEL || undefined,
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
  return {
    async generate<T>(call: ModelCall<T>): Promise<T> {
      const response = await client.messages.create({
        model: config.model,
        max_tokens: call.maxTokens ?? 16000,
        system: call.system,
        messages: [{ role: 'user', content: call.prompt }],
        output_config: { effort: call.effort ?? 'medium', format: zodOutputFormat(call.schema) },
      })
      if (response.stop_reason === 'refusal') {
        throw new ModelGatewayError('refused', `${call.feature}: the model declined the request`)
      }
      if (response.stop_reason === 'max_tokens') {
        throw new ModelGatewayError('truncated', `${call.feature}: the answer hit the token limit`)
      }
      const text = response.content.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('')
      const parsed = call.schema.safeParse(parseJson(text))
      if (!parsed.success) {
        throw new ModelGatewayError('invalid_output', `${call.feature}: the answer does not match the schema`)
      }
      return parsed.data
    },
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

export function createUnconfiguredGateway(): ModelGateway {
  return {
    async generate(call) {
      throw new ModelGatewayError('not_configured', `${call.feature}: AI_GATEWAY_API_KEY is not set`)
    },
  }
}
