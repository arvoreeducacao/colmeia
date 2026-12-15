import { z } from 'zod'
import { fetchJsonOr } from '../../api/fetch-json.js'

export const phishingApi = '/api/learning/phishing'

const status = z.enum(['draft', 'running', 'paused', 'finished'])
export type CampaignStatus = z.infer<typeof status>

const funnel = z.object({
  planned: z.number(),
  sent: z.number(),
  clicked: z.number(),
  submitted: z.number(),
  reported: z.number(),
})
export type Funnel = z.infer<typeof funnel>

const audience = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('everyone') }),
  z.object({ kind: z.literal('teams'), teamIds: z.array(z.string()) }),
  z.object({ kind: z.literal('positions'), positionIds: z.array(z.string()) }),
  z.object({ kind: z.literal('people'), personIds: z.array(z.string()) }),
  z.object({ kind: z.literal('security_trained') }),
])
export type CampaignAudience = z.infer<typeof audience>

const plan = z.object({
  emailsPerPerson: z.number(),
  gapDays: z.number(),
  windowDays: z.number(),
  sendDays: z.array(z.number()),
  startHour: z.number(),
  endHour: z.number(),
  repeatAfterDays: z.number(),
  everyMonths: z.number(),
})
export type CampaignPlan = z.infer<typeof plan>

export const defaultPlan: CampaignPlan = {
  emailsPerPerson: 1,
  gapDays: 14,
  windowDays: 10,
  sendDays: [1, 2, 3, 4, 5],
  startHour: 9,
  endHour: 18,
  repeatAfterDays: 30,
  everyMonths: 0,
}

const campaign = z.object({
  id: z.string(),
  name: z.string(),
  scenarioKeys: z.array(z.string()),
  audience,
  plan,
  status,
  createdAt: z.string(),
  startedAt: z.string().nullable(),
  round: z.number(),
  nextRoundAt: z.string().nullable(),
  funnel,
  nextSendAt: z.string().nullable(),
})
export type CampaignView = z.infer<typeof campaign>

export const phishingBoardSchema = z.object({
  sending: z.object({ enabled: z.boolean(), provider: z.enum(['log', 'cloudflare']), testOnly: z.boolean() }),
  scenarios: z.array(
    z.object({
      key: z.string(),
      label: z.string(),
      difficulty: z.number(),
      fromAddress: z.string(),
      ready: z.boolean(),
    }),
  ),
  campaigns: z.array(campaign),
  teams: z.array(z.object({ id: z.string(), name: z.string() })),
  positions: z.array(z.object({ id: z.string(), title: z.string() })),
  securityTrained: z.number(),
})
export type PhishingBoard = z.infer<typeof phishingBoardSchema>
export type ScenarioView = PhishingBoard['scenarios'][number]

const testResultSchema = z.object({ to: z.string(), delivered: z.boolean(), dryRun: z.boolean() })
export type TestResult = z.infer<typeof testResultSchema>

async function example(): Promise<PhishingBoard> {
  return (await import('./phishing-example.js')).phishingExample
}

export const loadPhishing = (signal: AbortSignal) =>
  fetchJsonOr(phishingApi, phishingBoardSchema, {
    signal,
    fallback: import.meta.env.DEV ? example : undefined,
  })

export type PhishingErrorCode = 'no_audience' | 'no_scenario' | 'invalid_state' | 'invalid_plan' | 'failed'

export class PhishingRequestError extends Error {
  constructor(readonly code: PhishingErrorCode) {
    super(code)
  }
}

const knownCodes = new Set<PhishingErrorCode>(['no_audience', 'no_scenario', 'invalid_state', 'invalid_plan'])

async function post<Schema extends z.ZodType>(
  path: string,
  schema: Schema,
  payload: unknown = {},
  method: 'POST' | 'PUT' = 'POST',
): Promise<z.infer<Schema>> {
  const response = await fetch(`${phishingApi}${path}`, {
    method,
    credentials: 'same-origin',
    headers: { accept: 'application/json', 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  })
  const body = (await response.json().catch(() => null)) as { error?: string } | null
  if (!response.ok) {
    const code = body?.error as PhishingErrorCode | undefined
    throw new PhishingRequestError(code && knownCodes.has(code) ? code : 'failed')
  }
  return schema.parse(body)
}

export type CampaignInput = {
  name: string
  scenarioKeys: string[]
  audience: CampaignAudience
  plan: CampaignPlan
}

export const saveCampaign = (id: string | null, input: CampaignInput) =>
  id
    ? post(`/campaigns/${encodeURIComponent(id)}`, z.object({ id: z.string() }), input, 'PUT')
    : post('/campaigns', z.object({ id: z.string() }), input)

export type CampaignAction = 'start' | 'pause' | 'resume' | 'finish'

export const runCampaignAction = (id: string, action: CampaignAction) =>
  post(`/campaigns/${encodeURIComponent(id)}/${action}`, z.object({ status }))

export const sendTest = (scenarioKey: string) => post('/test', testResultSchema, { scenarioKey })

export const errorCode = (error: unknown): PhishingErrorCode =>
  error instanceof PhishingRequestError ? error.code : 'failed'
