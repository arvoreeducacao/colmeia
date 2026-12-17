export type RecorderConfig = {
  apiUrl: string
  apiKey: string
  access: { clientId: string; clientSecret: string } | null
  loginGroup: string | null
  accountEmail: string | null
  botName: string
  language: string
  bucket: string
  region: string
}

const DEFAULT_BOT_NAME = 'Gravador da entrevista'

export function loadRecorderConfig(env: NodeJS.ProcessEnv = process.env): RecorderConfig | undefined {
  const { RECORDER_API_URL, RECORDER_API_KEY, RECORDINGS_BUCKET, AWS_REGION } = env
  const needed = { RECORDER_API_URL, RECORDER_API_KEY, RECORDINGS_BUCKET, AWS_REGION }
  const missing = Object.entries(needed)
    .filter(([, value]) => !value)
    .map(([name]) => name)
  if (missing.length === Object.keys(needed).length) return undefined
  if (missing.length > 0) {
    console.warn(`the interview recorder is off: ${missing.join(', ')} missing`)
    return undefined
  }
  if (!RECORDER_API_URL?.startsWith('https://')) {
    console.warn('the interview recorder is off: RECORDER_API_URL must be https')
    return undefined
  }
  const clientId = env.RECORDER_ACCESS_CLIENT_ID
  const clientSecret = env.RECORDER_ACCESS_CLIENT_SECRET
  if (Boolean(clientId) !== Boolean(clientSecret)) {
    console.warn(
      'the interview recorder is off: set RECORDER_ACCESS_CLIENT_ID with RECORDER_ACCESS_CLIENT_SECRET',
    )
    return undefined
  }
  return {
    apiUrl: RECORDER_API_URL.replace(/\/+$/, ''),
    apiKey: RECORDER_API_KEY as string,
    access: clientId && clientSecret ? { clientId, clientSecret } : null,
    loginGroup: env.RECORDER_LOGIN_GROUP || null,
    accountEmail: env.RECORDER_ACCOUNT_EMAIL?.trim().toLowerCase() || null,
    botName: env.RECORDER_BOT_NAME || DEFAULT_BOT_NAME,
    language: env.RECORDER_LANGUAGE || 'pt-BR',
    bucket: RECORDINGS_BUCKET as string,
    region: AWS_REGION as string,
  }
}

export type RecorderPhase = 'waiting' | 'recording' | 'ended' | 'failed' | 'erased'

export type RecorderState = { phase: RecorderPhase; failure: string | null; recordedSeconds: number | null }

export type TranscriptLine = { speaker: string; text: string; atSeconds: number }

export type MeetingRecorder = {
  join(input: { meetingUrl: string; endsAt: string; reference: string }): Promise<{ botId: string }>
  state(botId: string): Promise<RecorderState>
  transcript(botId: string, startedAtMs: number | null): Promise<TranscriptLine[]>
  recording(botId: string): Promise<{ url: string; startedAtMs: number | null } | null>
  erase(botId: string): Promise<void>
}

export class RecorderRequestError extends Error {
  constructor(
    readonly path: string,
    readonly status: number,
  ) {
    super(`meeting recorder ${path} answered ${status}`)
  }
}

const SILENCE_TIMEOUT_SECONDS = 15 * 60
const EARLIEST_SILENCE_CHECK_SECONDS = 60
const EVERYONE_LEFT_TIMEOUT_SECONDS = 60
const WAITING_ROOM_TIMEOUT_SECONDS = 15 * 60
const MAX_UPTIME_SECONDS = 3 * 60 * 60
const OTHER_RECORDERS = ['notetaker', 'meeting notes', 'assistant', 'gravador']

type ApiEvent = { type?: string; sub_type?: string | null; created_at?: string }
type ApiBot = { id?: string; state?: string; events?: ApiEvent[] }
type ApiUtterance = {
  speaker_name?: string
  timestamp_ms?: number
  transcription?: { transcript?: string } | string | null
}

const waitingStates = new Set([
  'ready',
  'scheduled',
  'staged',
  'joining',
  'waiting_room',
  'joined_not_recording',
  'connecting',
  'connected',
  'joining_breakout_room',
  'leaving_breakout_room',
])
const recordingStates = new Set([
  'joined_recording',
  'joined_recording_paused',
  'leaving',
  'post_processing',
  'disconnecting',
])

export function phaseOf(state: string | undefined): RecorderPhase {
  if (state === 'ended') return 'ended'
  if (state === 'data_deleted') return 'erased'
  if (state === 'fatal_error' || state === 'joined_recording_permission_denied') return 'failed'
  if (state && recordingStates.has(state)) return 'recording'
  if (state && waitingStates.has(state)) return 'waiting'
  return 'waiting'
}

export function recordedSecondsOf(events: ApiEvent[] | undefined): number | null {
  const at = (type: string) => {
    const found = events?.find((event) => event.type === type)?.created_at
    const time = found ? Date.parse(found) : Number.NaN
    return Number.isFinite(time) ? time : null
  }
  const start = at('joined_meeting') ?? at('recording_permission_granted')
  const end = at('left_meeting') ?? at('post_processing_completed')
  if (start === null || end === null || end <= start) return null
  return Math.round((end - start) / 1000)
}

export function failureOf(events: ApiEvent[] | undefined): string | null {
  const reasons = (events ?? [])
    .map((event) => event.sub_type)
    .filter((subType): subType is string => Boolean(subType))
  return reasons.at(-1) ?? null
}

export function leaveSettings(botName: string, endsAt: string, now: number) {
  const untilEnd = Math.ceil((Date.parse(endsAt) - now) / 1000)
  return {
    silence_activate_after_seconds: Number.isFinite(untilEnd)
      ? Math.max(EARLIEST_SILENCE_CHECK_SECONDS, untilEnd)
      : EARLIEST_SILENCE_CHECK_SECONDS,
    silence_timeout_seconds: SILENCE_TIMEOUT_SECONDS,
    only_participant_in_meeting_timeout_seconds: EVERYONE_LEFT_TIMEOUT_SECONDS,
    waiting_room_timeout_seconds: WAITING_ROOM_TIMEOUT_SECONDS,
    max_uptime_seconds: MAX_UPTIME_SECONDS,
    bot_keywords: [...OTHER_RECORDERS, botName.toLowerCase()],
  }
}

const textOf = (utterance: ApiUtterance) => {
  const value =
    typeof utterance.transcription === 'object'
      ? utterance.transcription?.transcript
      : utterance.transcription
  return typeof value === 'string' ? value.trim() : ''
}

export function transcriptLines(
  utterances: ApiUtterance[],
  botName: string,
  startedAtMs: number | null,
): TranscriptLine[] {
  const spoken = utterances.filter((utterance) => textOf(utterance))
  const first =
    startedAtMs ?? spoken.find((utterance) => typeof utterance.timestamp_ms === 'number')?.timestamp_ms ?? 0
  return spoken
    .filter((utterance) => (utterance.speaker_name ?? '').toLowerCase() !== botName.toLowerCase())
    .map((utterance) => ({
      speaker: utterance.speaker_name?.trim() || 'Participante',
      text: textOf(utterance),
      atSeconds: Math.max(0, Math.round(((utterance.timestamp_ms ?? first) - first) / 1000)),
    }))
}

export function createMeetingRecorder(
  config: RecorderConfig,
  fetcher: typeof fetch = fetch,
  now: () => number = Date.now,
): MeetingRecorder {
  const headers = (json: boolean): Record<string, string> => ({
    authorization: `Token ${config.apiKey}`,
    ...(json ? { 'content-type': 'application/json' } : {}),
    ...(config.access
      ? {
          'cf-access-client-id': config.access.clientId,
          'cf-access-client-secret': config.access.clientSecret,
        }
      : {}),
  })
  const request = async <T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> => {
    const response = await fetcher(`${config.apiUrl}/api/v1${path}`, {
      method: init.method ?? 'GET',
      headers: headers(init.body !== undefined),
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      redirect: 'manual',
    })
    if (!response.ok)
      throw new RecorderRequestError(path.replace(/bot_[A-Za-z0-9]+/, ':bot'), response.status)
    return (await response.json()) as T
  }
  const bot = (botId: string) => `/bots/${encodeURIComponent(botId)}`
  return {
    async join({ meetingUrl, endsAt, reference }) {
      const created = await request<ApiBot>('/bots', {
        method: 'POST',
        body: {
          meeting_url: meetingUrl,
          bot_name: config.botName,
          metadata: { source: 'colmeia', reference },
          recording_settings: {
            format: 'mp4',
            view: 'speaker_view',
            record_participant_speech_start_stop_events: true,
          },
          automatic_leave_settings: leaveSettings(config.botName, endsAt, now()),
          transcription_settings: { meeting_closed_captions: { google_meet_language: config.language } },
          ...(config.loginGroup
            ? {
                google_meet_settings: {
                  use_login: true,
                  login_mode: 'always',
                  login_group_name: config.loginGroup,
                },
              }
            : {}),
        },
      })
      if (!created.id) throw new Error('the meeting recorder created a bot without an id')
      return { botId: created.id }
    },
    async state(botId) {
      const found = await request<ApiBot>(bot(botId))
      const phase = phaseOf(found.state)
      return {
        phase,
        failure: phase === 'failed' ? (failureOf(found.events) ?? found.state ?? 'unknown') : null,
        recordedSeconds: recordedSecondsOf(found.events),
      }
    },
    async transcript(botId, startedAtMs) {
      const raw = await request<ApiUtterance[] | { results?: ApiUtterance[] }>(
        `${bot(botId)}/transcript`,
      ).catch((error: unknown) => {
        if (error instanceof RecorderRequestError && error.status === 404) return []
        throw error
      })
      return transcriptLines(Array.isArray(raw) ? raw : (raw.results ?? []), config.botName, startedAtMs)
    },
    async recording(botId) {
      const raw = await request<{ url?: string | null; start_timestamp_ms?: number | null }>(
        `${bot(botId)}/recording`,
      ).catch((error: unknown) => {
        if (error instanceof RecorderRequestError && error.status === 404) return { url: null }
        throw error
      })
      if (!raw.url?.startsWith('https://')) return null
      return { url: raw.url, startedAtMs: raw.start_timestamp_ms ?? null }
    },
    async erase(botId) {
      await request(`${bot(botId)}/delete_data`, { method: 'POST' })
    },
  }
}
