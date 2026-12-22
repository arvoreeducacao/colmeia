import { createHash, timingSafeEqual } from 'node:crypto'

const BASE_URL = 'https://api.elevenlabs.io'
const SECRET_NAME = 'colmeia-recruiting-persona'
export const MAX_CALL_SECONDS = 600
export const PERSONA_MODEL_ID = 'colmeia-recruiting-persona'
const TTS_MODEL = 'eleven_v4'
const SESSION_KEY = 'trial_call_id'

export const VOICES = [
  { id: 'GM2UA3fbsIaLHcswCDX9', gender: 'female' },
  { id: 'cyD08lEy76q03ER1jZ7y', gender: 'female' },
  { id: 'S4M4JhZIzYGUlDsYIOow', gender: 'female' },
  { id: 'ORgG8rwdAiMYRug8RJwR', gender: 'female' },
  { id: 'UZ8QqWVrz7tMdxiglcLh', gender: 'female' },
  { id: 'EbiSUflQjzm4g7S895SC', gender: 'male' },
  { id: 'oArP4WehPe3qjqvCwHNo', gender: 'male' },
  { id: 'bJrNspxJVFovUxNBQ0wh', gender: 'male' },
] as const
export const DEFAULT_VOICE_ID = VOICES[0].id

export const voiceOf = (voiceId: string | null) =>
  voiceId && VOICES.some((voice) => voice.id === voiceId) ? voiceId : DEFAULT_VOICE_ID

export class VoiceRequestError extends Error {
  constructor(
    readonly status: number,
    detail: string,
  ) {
    super(`voice provider ${status}: ${detail.slice(0, 300)}`)
  }
}

export class VoiceUnavailableError extends Error {
  constructor() {
    super('the voice provider is not configured')
  }
}

export type VoiceConfig = { apiKey: string; llmKey: string; baseUrl: string }

export function loadVoiceConfig(
  baseUrl: string,
  env: NodeJS.ProcessEnv = process.env,
): VoiceConfig | undefined {
  const apiKey = env.ELEVENLABS_API_KEY
  const llmKey = env.RECRUITING_VOICE_LLM_KEY
  if (!apiKey && !llmKey) return undefined
  if (!apiKey || !llmKey || llmKey.length < 32) {
    console.warn(
      'the sales call is off: ELEVENLABS_API_KEY and RECRUITING_VOICE_LLM_KEY (32+ characters) go together',
    )
    return undefined
  }
  return { apiKey, llmKey, baseUrl: baseUrl.replace(/\/$/, '') }
}

export type ConversationTurn = { role?: unknown; message?: unknown; time_in_call_secs?: unknown }

export type ProviderConversation = {
  agent_id?: unknown
  status?: unknown
  transcript?: unknown
  metadata?: { call_duration_secs?: unknown } | null
  conversation_initiation_client_data?: { custom_llm_extra_body?: unknown } | null
}

export type VoiceClient = {
  ensureSecret(value: string): Promise<string>
  createAgent(body: Record<string, unknown>): Promise<string>
  updateAgent(agentId: string, body: Record<string, unknown>): Promise<void>
  agentExists(agentId: string): Promise<boolean>
  signedUrl(agentId: string): Promise<string>
  conversation(conversationId: string): Promise<ProviderConversation | null>
  audio(conversationId: string): Promise<Response | null>
  deleteConversation(conversationId: string): Promise<void>
}

export function createVoiceClient(apiKey: string, fetcher: typeof fetch = fetch): VoiceClient {
  let secretId: string | null = null
  const request = async <T>(
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
    path: string,
    body?: unknown,
  ): Promise<T> => {
    const response = await fetcher(`${BASE_URL}${path}`, {
      method,
      headers: {
        'xi-api-key': apiKey,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    })
    const raw = await response.text()
    if (!response.ok) throw new VoiceRequestError(response.status, raw)
    return (raw ? JSON.parse(raw) : {}) as T
  }
  const missing = (error: unknown) => error instanceof VoiceRequestError && error.status === 404
  return {
    async ensureSecret(value) {
      if (secretId) return secretId
      const listed = await request<{ secrets?: { secret_id: string; name: string }[] }>(
        'GET',
        '/v1/convai/secrets',
      )
      const found = listed.secrets?.find((secret) => secret.name === SECRET_NAME)
      secretId =
        found?.secret_id ??
        (
          await request<{ secret_id: string }>('POST', '/v1/convai/secrets', {
            type: 'new',
            name: SECRET_NAME,
            value,
          })
        ).secret_id
      return secretId
    },
    async createAgent(body) {
      return (await request<{ agent_id: string }>('POST', '/v1/convai/agents/create', body)).agent_id
    },
    async updateAgent(agentId, body) {
      await request('PATCH', `/v1/convai/agents/${encodeURIComponent(agentId)}`, body)
    },
    async agentExists(agentId) {
      try {
        await request('GET', `/v1/convai/agents/${encodeURIComponent(agentId)}`)
        return true
      } catch (error) {
        if (missing(error)) return false
        throw error
      }
    },
    async signedUrl(agentId) {
      const result = await request<{ signed_url?: string }>(
        'GET',
        `/v1/convai/conversation/get-signed-url?agent_id=${encodeURIComponent(agentId)}`,
      )
      if (!result.signed_url) throw new VoiceRequestError(502, 'signed url missing')
      return result.signed_url
    },
    async conversation(conversationId) {
      try {
        return await request<ProviderConversation>(
          'GET',
          `/v1/convai/conversations/${encodeURIComponent(conversationId)}`,
        )
      } catch (error) {
        if (missing(error)) return null
        throw error
      }
    },
    async audio(conversationId) {
      const response = await fetcher(
        `${BASE_URL}/v1/convai/conversations/${encodeURIComponent(conversationId)}/audio`,
        {
          headers: { 'xi-api-key': apiKey },
        },
      )
      return response.ok ? response : null
    },
    async deleteConversation(conversationId) {
      try {
        await request('DELETE', `/v1/convai/conversations/${encodeURIComponent(conversationId)}`)
      } catch (error) {
        if (!missing(error)) throw error
      }
    },
  }
}

const AGENT_PROMPT =
  'You play a school employee in a sales call. The persona of each call comes from the custom LLM.'

export function agentConfig(input: { llmUrl: string; secretId: string }): Record<string, unknown> {
  return {
    name: 'Colmeia recruiting persona',
    tags: ['colmeia', 'recruiting'],
    conversation_config: {
      agent: {
        first_message: '',
        language: 'pt-br',
        prompt: {
          prompt: AGENT_PROMPT,
          llm: 'custom-llm',
          custom_llm: {
            url: input.llmUrl,
            model_id: PERSONA_MODEL_ID,
            api_key: { secret_id: input.secretId },
          },
        },
      },
      tts: { model_id: TTS_MODEL, voice_id: DEFAULT_VOICE_ID },
      turn: { turn_timeout: 10, silence_end_call_timeout: 60 },
      conversation: {
        max_duration_seconds: MAX_CALL_SECONDS,
        client_events: ['audio', 'interruption', 'agent_response', 'user_transcript'],
      },
    },
    platform_settings: {
      privacy: { record_voice: true },
      overrides: {
        custom_llm_extra_body: true,
        conversation_config_override: { agent: { first_message: true }, tts: { voice_id: true } },
      },
    },
  }
}

export const configHash = (config: Record<string, unknown>) =>
  createHash('sha256').update(JSON.stringify(config)).digest('hex').slice(0, 16)

export const sessionExtraBody = (callId: string) => ({ [SESSION_KEY]: callId })

export function callIdOf(body: Record<string, unknown>): string | null {
  const nested = (value: unknown): unknown =>
    value && typeof value === 'object' ? (value as Record<string, unknown>)[SESSION_KEY] : null
  const found = [
    body[SESSION_KEY],
    nested(body.custom_llm_extra_body),
    nested(body.elevenlabs_extra_body),
    nested(body.extra_body),
  ].find((value): value is string => typeof value === 'string' && /^[0-9a-f-]{36}$/i.test(value))
  return found ?? null
}

export function sameKey(expected: string, authorization: string | undefined | null): boolean {
  const header = String(authorization ?? '').trim()
  const provided = header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : header
  const a = Buffer.from(provided)
  const b = Buffer.from(expected)
  return expected.length > 0 && a.length === b.length && timingSafeEqual(a, b)
}

export type CallVerdict = 'ready' | 'pending' | 'failed' | 'mismatch'

export function conversationVerdict(
  conversation: ProviderConversation,
  expected: { agentId: string; callId: string },
): CallVerdict {
  if (conversation.agent_id !== expected.agentId) return 'mismatch'
  if (conversation.status === 'failed') return 'failed'
  if (conversation.status !== 'done') return 'pending'
  const extra = conversation.conversation_initiation_client_data?.custom_llm_extra_body
  const boundTo =
    extra && typeof extra === 'object' ? (extra as Record<string, unknown>)[SESSION_KEY] : undefined
  if (boundTo === undefined) return 'pending'
  return boundTo === expected.callId ? 'ready' : 'mismatch'
}

export function durationOf(conversation: ProviderConversation): number | null {
  const seconds = Number(conversation.metadata?.call_duration_secs)
  return Number.isFinite(seconds) && seconds >= 0 ? Math.round(seconds) : null
}
