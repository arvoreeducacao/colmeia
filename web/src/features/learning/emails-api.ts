import { z } from 'zod'
import { fetchJsonOr } from '../../api/fetch-json.js'

const learningApi = '/api/learning'

export const emailStatus = z.enum(['idle', 'running', 'paused', 'finished'])
export type EmailStatus = z.infer<typeof emailStatus>

export const funnelSchema = z.object({
  planned: z.number(),
  sent: z.number(),
  clicked: z.number().nullable(),
  submitted: z.number().nullable(),
  reported: z.number().nullable(),
})
export type Funnel = z.infer<typeof funnelSchema>

export const audienceSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('everyone') }),
  z.object({ kind: z.literal('leaders') }),
  z.object({ kind: z.literal('teams'), teamIds: z.array(z.string()) }),
  z.object({ kind: z.literal('positions'), positionIds: z.array(z.string()) }),
  z.object({ kind: z.literal('people'), personIds: z.array(z.string()) }),
  z.object({ kind: z.literal('security_trained') }),
  z.object({ kind: z.literal('newcomers'), since: z.string() }),
])
export type TrackAudience = z.infer<typeof audienceSchema>

export const emailPlanSchema = z.object({
  windowDays: z.number(),
  gapDays: z.number(),
  sendDays: z.array(z.number()),
  startHour: z.number(),
  endHour: z.number(),
  repeatAfterDays: z.number(),
  everyMonths: z.number(),
})
export type EmailPlan = z.infer<typeof emailPlanSchema>

export const defaultEmailPlan: EmailPlan = {
  windowDays: 10,
  gapDays: 14,
  sendDays: [1, 2, 3, 4, 5],
  startHour: 9,
  endHour: 18,
  repeatAfterDays: 30,
  everyMonths: 0,
}

export const maxEmailSteps = 6

export const emailContentSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('bait'), scenarioKeys: z.array(z.string()) }),
  z.object({ type: z.literal('plain'), subject: z.string(), body: z.array(z.string()) }),
])

export const emailStepSchema = z.object({
  id: z.string(),
  kind: z.literal('email'),
  title: z.string(),
  email: emailContentSchema,
})
export type EmailStep = z.infer<typeof emailStepSchema>

export const trackEmailsSchema = z.object({
  status: emailStatus,
  round: z.number(),
  startedAt: z.string().nullable(),
  nextSendAt: z.string().nullable(),
  nextRoundAt: z.string().nullable(),
  funnel: funnelSchema,
  steps: z.number(),
  plan: emailPlanSchema,
})
export type TrackEmails = z.infer<typeof trackEmailsSchema>

export const emailBoardSchema = z.object({
  sending: z.object({
    enabled: z.boolean(),
    provider: z.enum(['log', 'cloudflare']),
    testOnly: z.boolean(),
    plainReady: z.boolean(),
  }),
  scenarios: z.array(
    z.object({
      key: z.string(),
      label: z.string(),
      difficulty: z.number(),
      fromAddress: z.string(),
      ready: z.boolean(),
    }),
  ),
  teams: z.array(z.object({ id: z.string(), name: z.string() })),
  positions: z.array(z.object({ id: z.string(), title: z.string(), archived: z.boolean().optional() })),
  people: z.array(z.object({ id: z.string(), name: z.string() })),
  securityTrained: z.number(),
})
export type EmailBoard = z.infer<typeof emailBoardSchema>
export type ScenarioView = EmailBoard['scenarios'][number]

const settingsLesson = z.object({
  kind: z.literal('lesson'),
  id: z.string(),
  title: z.string(),
  lessonKind: z.enum([
    'judge',
    'spot',
    'choice',
    'chat',
    'challenge',
    'trophy',
    'video',
    'material',
    'track',
    'survey',
  ]),
  cases: z.number(),
})
export type SettingsLesson = z.infer<typeof settingsLesson>

export const settingsSchema = z.object({
  id: z.string(),
  title: z.string(),
  type: z.string(),
  required: z.boolean(),
  dueOn: z.string().nullable().default(null),
  audience: audienceSchema,
  emailPlan: emailPlanSchema,
  hasLessons: z.boolean(),
  locked: z.boolean(),
  units: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      steps: z.array(z.union([settingsLesson, emailStepSchema])),
    }),
  ),
})
export type TrackSettings = z.infer<typeof settingsSchema>
export type SettingsStep = TrackSettings['units'][number]['steps'][number]

const testResultSchema = z.object({ to: z.string(), delivered: z.boolean(), dryRun: z.boolean() })
export type TestResult = z.infer<typeof testResultSchema>

const examples = () => import('./emails-example.js')
const devOnly = <T>(fallback: () => Promise<T>) => (import.meta.env.DEV ? fallback : undefined)

export const loadEmailBoard = (signal: AbortSignal) =>
  fetchJsonOr(`${learningApi}/emails`, emailBoardSchema, {
    signal,
    fallback: devOnly(async () => (await examples()).emailBoardExample),
  })

export const loadSettings = (trackId: string) => (signal: AbortSignal) =>
  fetchJsonOr(`${learningApi}/tracks/${encodeURIComponent(trackId)}/settings`, settingsSchema, {
    signal,
    fallback: devOnly(async () => {
      const found = await examples()
      return trackId === found.lessonSettingsExample.id ? found.lessonSettingsExample : found.settingsExample
    }),
  })

export type EmailErrorCode =
  | 'no_audience'
  | 'no_scenario'
  | 'no_sender'
  | 'invalid_state'
  | 'invalid_plan'
  | 'invalid_steps'
  | 'invalid_audience'
  | 'unknown_scenario'
  | 'emails_running'
  | 'failed'

export class EmailRequestError extends Error {
  constructor(readonly code: EmailErrorCode) {
    super(code)
  }
}

const knownCodes = new Set<EmailErrorCode>([
  'no_audience',
  'no_scenario',
  'no_sender',
  'invalid_state',
  'invalid_plan',
  'invalid_steps',
  'invalid_audience',
  'unknown_scenario',
  'emails_running',
])

async function send<Schema extends z.ZodType>(
  path: string,
  schema: Schema,
  payload: unknown = {},
  method: 'POST' | 'PUT' = 'POST',
): Promise<z.infer<Schema>> {
  const response = await fetch(`${learningApi}${path}`, {
    method,
    credentials: 'same-origin',
    headers: { accept: 'application/json', 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  })
  const body = (await response.json().catch(() => null)) as { error?: string } | null
  if (!response.ok) {
    const code = body?.error as EmailErrorCode | undefined
    throw new EmailRequestError(code && knownCodes.has(code) ? code : 'failed')
  }
  return schema.parse(body)
}

export type SettingsInput = {
  title: string
  type: string
  required: boolean
  dueOn: string | null
  audience: TrackAudience
  emailPlan: EmailPlan
  units: { id: string; steps: ({ kind: 'lesson'; id: string } | EmailStep)[] }[]
}

export type NewTrackInput = {
  title: string
  type: string
  audience: TrackAudience
  emailPlan: EmailPlan
  steps: EmailStep[]
}

const savedSchema = z.object({ id: z.string() })

export const saveSettings = (trackId: string, input: SettingsInput) =>
  send(`/tracks/${encodeURIComponent(trackId)}/settings`, savedSchema, input, 'PUT')

export const createTrackType = (name: string) =>
  send('/track-types', z.object({ id: z.string(), name: z.string() }), { name })

export const createTrack = (input: NewTrackInput) => send('/tracks', savedSchema, input)

export type EmailAction = 'start' | 'pause' | 'resume' | 'finish'

export const runEmails = (trackId: string, action: EmailAction) =>
  send(`/tracks/${encodeURIComponent(trackId)}/emails/${action}`, z.object({ status: emailStatus }))

export const sendTest = (scenarioKey: string) => send('/emails/test', testResultSchema, { scenarioKey })

export const errorCode = (error: unknown): EmailErrorCode =>
  error instanceof EmailRequestError ? error.code : 'failed'
