import { z } from 'zod'
import {
  type AwsCredentials,
  sha256Hex,
  signedCallerIdentity,
  taskCredentials,
} from '../../accounts/caller-identity.js'
import { BODY_HASH_HEADER, IDENTITY_HEADER } from '../../accounts/executor-service.js'
import { accessHeadersOf, httpsBase } from '../../accounts/http.js'

export const TEAM_AVERAGES_PURPOSE = 'crm:training-averages'
export const MIN_PEOPLE = 5
const FRESH_MS = 15 * 60_000
const RETRY_MS = 60_000
const TIMEOUT_MS = 10_000
const MAX_BYTES = 1024 * 1024

const averageSchema = z.object({
  average: z.number().min(0).max(10),
  people: z.number().int().min(1),
})

const answerSchema = z.object({
  scenarios: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(300),
        overall: averageSchema,
        criteria: z.array(averageSchema.extend({ question: z.string().trim().min(1).max(500) })).max(50),
      }),
    )
    .max(500),
})

export type ScenarioAverage = z.infer<typeof answerSchema>['scenarios'][number]
export type TeamAverages = { available: boolean; scenarios: ScenarioAverage[] }
export type TeamAveragesReader = () => Promise<TeamAverages>
export type TeamAveragesConfig = { baseUrl: string; accessHeaders: Record<string, string> }

const NONE: TeamAverages = { available: false, scenarios: [] }

export const noTeamAverages: TeamAveragesReader = async () => NONE

export function teamAveragesConfigOf(env: NodeJS.ProcessEnv = process.env): TeamAveragesConfig | null {
  const url = env.CRM_COLMEIA_URL?.trim()
  if (!url) return null
  return { baseUrl: httpsBase(url, 'CRM_COLMEIA_URL'), accessHeaders: accessHeadersOf(env) }
}

const enoughPeople = ({ people }: { people: number }) => people >= MIN_PEOPLE

export function createTeamAveragesReader(
  config: TeamAveragesConfig,
  deps: { fetcher?: typeof fetch; credentials?: () => Promise<AwsCredentials>; now?: () => Date } = {},
): TeamAveragesReader {
  const fetcher = deps.fetcher ?? fetch
  const credentials = deps.credentials ?? taskCredentials
  const now = deps.now ?? (() => new Date())
  let last = NONE
  let until = 0
  let reading: Promise<TeamAverages> | null = null

  const read = async (): Promise<TeamAverages> => {
    const identity = signedCallerIdentity(
      await credentials(),
      [[BODY_HASH_HEADER, sha256Hex(TEAM_AVERAGES_PURPOSE)]],
      now(),
    )
    const response = await fetcher(`${config.baseUrl}/internal/colmeia/training-averages`, {
      headers: { accept: 'application/json', ...config.accessHeaders, [IDENTITY_HEADER]: identity },
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined)
      throw new Error(`the CRM answered ${response.status}`)
    }
    const body = await response.text()
    if (body.length > MAX_BYTES) throw new Error('the CRM answered too much')
    const { scenarios } = answerSchema.parse(JSON.parse(body))
    return {
      available: true,
      scenarios: scenarios
        .filter(({ overall }) => enoughPeople(overall))
        .map((scenario) => ({ ...scenario, criteria: scenario.criteria.filter(enoughPeople) })),
    }
  }

  return () => {
    if (now().getTime() < until) return Promise.resolve(last)
    reading ??= read()
      .then((answer) => {
        last = answer
        until = now().getTime() + FRESH_MS
        return answer
      })
      .catch((error: unknown) => {
        console.error('team averages', error instanceof Error ? error.message.slice(0, 200) : 'failed')
        until = now().getTime() + RETRY_MS
        return last
      })
      .finally(() => {
        reading = null
      })
    return reading
  }
}
