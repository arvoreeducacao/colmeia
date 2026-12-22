import { z } from 'zod'
import { keepsAccessOf } from '../access/model.js'
import { type AccessExecutor, DAILY_LIMIT, ExecutorFailure } from '../access/ports.js'
import type { Person } from '../core/types.js'
import { type AwsCredentials, sha256Hex, signedCallerIdentity, taskCredentials } from './caller-identity.js'
import { accessHeadersOf, httpsBase, READ_TIMEOUT_MS } from './http.js'
import type { RevokerPeople } from './revoker.js'
import { type ExternalAccount, ReadingUnavailable } from './types.js'

export type ExecutorServiceConfig = { baseUrl: string; accessHeaders: Record<string, string> }

export type ExecutorMode = 'off' | 'read' | 'on'

export type ServiceSystem = { id: string; name: string; grant: boolean; revoke: boolean }

export type ServiceOrder = {
  action: 'grant' | 'revoke'
  system: string
  email: string
  name: string
  scope: string | null
  githubLogin: string | null
}

export type ServiceOutcome = {
  outcome: 'done' | 'absent' | 'existing' | 'needs_person'
  detail: string | null
  reason?: string
}

export const IDENTITY_HEADER = 'x-colmeia-identity'
export const BODY_HASH_HEADER = 'x-colmeia-body-sha256'

export const SELF_MANAGED_SYSTEMS: ReadonlySet<string> = new Set(['aws', 'google', 'arvore'])

export const SIGN_UP_SYSTEMS: readonly string[] = ['slack']

const SERVICE = 'o serviço de acessos'
const SERVICE_TITLE = 'O serviço de acessos'
const MAX_DETAIL = 300

const systemsSchema = z.object({
  systems: z
    .array(
      z.object({
        id: z.string().regex(/^[a-z0-9-]{1,80}$/),
        name: z.string().trim().min(1).max(60),
        grant: z.boolean(),
        revoke: z.boolean(),
      }),
    )
    .max(100),
})

const MAX_ACCOUNTS = 20_000

const accountsSchema = z.object({
  accounts: z
    .array(
      z.object({
        id: z.string().min(1).max(300),
        emails: z.array(z.string().max(320)).max(20),
        name: z
          .string()
          .nullable()
          .transform((value) => value?.slice(0, 200) ?? null),
        login: z
          .string()
          .nullable()
          .transform((value) => value?.slice(0, 200) ?? null),
        active: z.boolean(),
      }),
    )
    .max(MAX_ACCOUNTS),
})

const notListableSchema = z.object({ error: z.literal('not_listable'), reason: z.string().nullish() })

const refusalSchema = z.object({
  error: z.string().regex(/^[a-z_]{1,40}$/),
  detail: z.string().nullish(),
})

const outcomeSchema = z.object({
  outcome: z.enum(['done', 'absent', 'existing', 'needs_person']),
  detail: z.string().nullish(),
  reason: z
    .string()
    .regex(/^[a-z_]{1,40}$/)
    .nullish()
    .catch(null),
})

export function executorModeOf(env: NodeJS.ProcessEnv): ExecutorMode {
  const mode = env.ACCESS_EXECUTOR_MODE?.trim() || 'off'
  if (mode !== 'off' && mode !== 'read' && mode !== 'on')
    throw new Error('ACCESS_EXECUTOR_MODE must be off, read or on')
  if (mode !== 'off' && !env.ACCESS_EXECUTOR_URL?.trim())
    throw new Error('ACCESS_EXECUTOR_MODE needs ACCESS_EXECUTOR_URL')
  return mode
}

export function executorExitsOf(env: NodeJS.ProcessEnv, mode: ExecutorMode): boolean {
  const exits = env.ACCESS_EXECUTOR_EXITS?.trim() || 'off'
  if (exits !== 'off' && exits !== 'on') throw new Error('ACCESS_EXECUTOR_EXITS must be off or on')
  if (exits === 'on' && mode !== 'on') throw new Error('ACCESS_EXECUTOR_EXITS needs ACCESS_EXECUTOR_MODE on')
  return exits === 'on'
}

export function googleSuspendByServiceOf(env: NodeJS.ProcessEnv, mode: ExecutorMode): boolean {
  const value = env.ACCESS_GOOGLE_SUSPEND_BY_SERVICE?.trim() || 'off'
  if (value !== 'off' && value !== 'on') throw new Error('ACCESS_GOOGLE_SUSPEND_BY_SERVICE must be off or on')
  if (value === 'on' && mode !== 'on')
    throw new Error('ACCESS_GOOGLE_SUSPEND_BY_SERVICE needs ACCESS_EXECUTOR_MODE on')
  return value === 'on'
}

export function executorServiceConfigOf(env: NodeJS.ProcessEnv): ExecutorServiceConfig | null {
  const url = env.ACCESS_EXECUTOR_URL?.trim()
  if (!url) return null
  const accessHeaders = accessHeadersOf(env)
  if (Object.keys(accessHeaders).length === 0)
    throw new Error('ACCESS_EXECUTOR_URL needs INTERNAL_ACCESS_CLIENT_ID and INTERNAL_ACCESS_CLIENT_SECRET')
  return { baseUrl: httpsBase(url, 'ACCESS_EXECUTOR_URL'), accessHeaders }
}

export const cleanDetail = (value: string | null | undefined) => {
  const text = value?.replace(/\s+/g, ' ').trim()
  if (!text) return null
  return text.length > MAX_DETAIL ? `${text.slice(0, MAX_DETAIL - 1)}…` : text
}

export type ExecutorServiceClient = {
  systems(): Promise<ServiceSystem[]>
  order(order: ServiceOrder): Promise<ServiceOutcome>
  accounts(system: string): Promise<ExternalAccount[]>
}

export type ServiceSender = (method: 'GET' | 'POST', path: string, body: string) => Promise<Response>

export async function failureOf(response: Response): Promise<ExecutorFailure> {
  if (response.status === 401 || response.status === 403)
    return new ExecutorFailure('identity_refused', `${SERVICE_TITLE} recusou a identidade da Colmeia.`)
  const refusal = refusalSchema.safeParse(await response.json().catch(() => undefined))
  const detail = refusal.success ? cleanDetail(refusal.data.detail) : null
  return new ExecutorFailure(
    refusal.success ? refusal.data.error : 'service_error',
    detail ?? `${SERVICE_TITLE} respondeu com erro (${response.status}).`,
  )
}

export function createServiceSender(
  config: ExecutorServiceConfig,
  deps: {
    fetcher?: typeof fetch
    credentials?: () => Promise<AwsCredentials>
    now?: () => Date
  } = {},
): ServiceSender {
  const fetcher = deps.fetcher ?? fetch
  const credentials = deps.credentials ?? taskCredentials
  const now = deps.now ?? (() => new Date())
  let lastSignedSecond = 0
  const signingTime = () => {
    const second = Math.max(Math.floor(now().getTime() / 1000), lastSignedSecond + 1)
    lastSignedSecond = second
    return new Date(second * 1000)
  }

  return async (method, path, body) => {
    let identity: AwsCredentials
    try {
      identity = await credentials()
    } catch {
      throw new ExecutorFailure('identity_missing', `A Colmeia não conseguiu se identificar para ${SERVICE}.`)
    }
    const bodyHash = sha256Hex(body)
    try {
      return await fetcher(`${config.baseUrl}${path}`, {
        method,
        headers: {
          accept: 'application/json',
          ...(method === 'POST' ? { 'content-type': 'application/json' } : {}),
          ...config.accessHeaders,
          [IDENTITY_HEADER]: signedCallerIdentity(identity, [[BODY_HASH_HEADER, bodyHash]], signingTime()),
        },
        ...(method === 'POST' ? { body } : {}),
        redirect: 'manual',
        signal: AbortSignal.timeout(READ_TIMEOUT_MS),
      })
    } catch {
      throw new ExecutorFailure('service_unreachable', `Não deu para falar com ${SERVICE}.`)
    }
  }
}

export function createExecutorServiceClient(
  config: ExecutorServiceConfig,
  deps: Parameters<typeof createServiceSender>[1] = {},
  send: ServiceSender = createServiceSender(config, deps),
): ExecutorServiceClient {
  return {
    async systems() {
      const response = await send('GET', '/internal/colmeia/systems', '')
      if (response.status === 401 || response.status === 403)
        throw new ExecutorFailure('identity_refused', `${SERVICE_TITLE} recusou a identidade da Colmeia.`)
      if (!response.ok)
        throw new ExecutorFailure(
          'service_error',
          `${SERVICE_TITLE} respondeu com erro (${response.status}).`,
        )
      const parsed = systemsSchema.safeParse(await response.json().catch(() => undefined))
      if (!parsed.success)
        throw new ExecutorFailure(
          'unexpected_answer',
          `${SERVICE_TITLE} respondeu uma lista que a Colmeia não entende.`,
        )
      return parsed.data.systems
    },

    async accounts(system) {
      const response = await send('GET', `/internal/colmeia/accounts?${new URLSearchParams({ system })}`, '')
      if (response.status === 401 || response.status === 403)
        throw new ExecutorFailure('identity_refused', `${SERVICE_TITLE} recusou a identidade da Colmeia.`)
      const body = await response.json().catch(() => undefined)
      if (response.status === 409) {
        const refusal = notListableSchema.safeParse(body)
        if (refusal.success)
          throw new ReadingUnavailable(
            cleanDetail(refusal.data.reason) ?? `${SERVICE_TITLE} não lista as contas desse sistema.`,
          )
      }
      if (!response.ok) {
        const refusal = refusalSchema.safeParse(body)
        const detail = refusal.success ? cleanDetail(refusal.data.detail) : null
        throw new ExecutorFailure(
          refusal.success ? refusal.data.error : 'service_error',
          detail ?? `${SERVICE_TITLE} respondeu com erro (${response.status}).`,
        )
      }
      const parsed = accountsSchema.safeParse(body)
      if (!parsed.success)
        throw new ExecutorFailure(
          'unexpected_answer',
          `${SERVICE_TITLE} respondeu uma lista de contas que a Colmeia não entende.`,
        )
      return parsed.data.accounts.map((account) => ({
        id: account.id,
        emails: account.emails.map((email) => email.trim().toLowerCase()).filter(Boolean),
        name: account.name,
        login: account.login,
        active: account.active,
      }))
    },

    async order(order) {
      const response = await send('POST', '/internal/colmeia/access', JSON.stringify(order))
      if (!response.ok) throw await failureOf(response)
      const parsed = outcomeSchema.safeParse(await response.json().catch(() => undefined))
      if (!parsed.success)
        throw new ExecutorFailure('unexpected_answer', `${SERVICE_TITLE} respondeu de um jeito inesperado.`)
      return {
        outcome: parsed.data.outcome,
        detail: cleanDetail(parsed.data.detail),
        ...(parsed.data.reason ? { reason: parsed.data.reason } : {}),
      }
    },
  }
}

export const personFailure = (result: ServiceOutcome, fallback: string) =>
  new ExecutorFailure(result.reason === 'daily_limit' ? DAILY_LIMIT : 'needs_person', result.detail ?? fallback)

export type ServiceExecutorDeps = {
  people: RevokerPeople
  githubLogin?: (person: Person) => Promise<string | null>
}

export function createServiceExecutor(
  system: ServiceSystem,
  client: ExecutorServiceClient,
  deps: ServiceExecutorDeps,
): AccessExecutor {
  const waitsForPerson = (result: ServiceOutcome) =>
    personFailure(result, `O ${system.name} precisa de alguém da engenharia antes.`)
  const unexpected = () =>
    new ExecutorFailure('unexpected_answer', `${SERVICE_TITLE} respondeu de um jeito inesperado.`)

  const orderFor = async (action: ServiceOrder['action'], person: Person, scope: string | null) => {
    const email = person.workEmail?.trim().toLowerCase()
    if (!email) throw new ExecutorFailure('no_work_email', 'A pessoa não tem e-mail de trabalho no cadastro.')
    return client.order({
      action,
      system: system.id,
      email,
      name: person.name,
      scope,
      githubLogin: (await deps.githubLogin?.(person)) ?? null,
    })
  }

  return {
    systemId: system.id,
    removesWholeAccount: true,
    findsAccount: true,
    ...(system.grant && !SIGN_UP_SYSTEMS.includes(system.id)
      ? {
          async grant(person: Person, options: { groups?: string[] }) {
            const result = await orderFor('grant', person, options.groups?.[0] ?? null)
            if (result.outcome === 'needs_person') throw waitsForPerson(result)
            if (result.outcome === 'absent') throw unexpected()
            return {
              outcome: result.outcome === 'existing' ? ('existing' as const) : ('created' as const),
              accountRef: person.workEmail.trim().toLowerCase(),
            }
          },
        }
      : {}),
    async revoke(person, _grant, options) {
      const latest = (await deps.people.listPeople()).find((item) => item.id === person.id)
      if (!options?.leaving && keepsAccessOf(latest ?? person))
        throw new ExecutorFailure(
          'still_here',
          'Esta pessoa continua na empresa, então a Colmeia não remove a conta dela.',
        )
      const result = await orderFor('revoke', latest ?? person, null)
      if (result.outcome === 'needs_person') throw waitsForPerson(result)
      if (result.outcome === 'existing') throw unexpected()
      return { outcome: result.outcome === 'done' ? 'removed' : 'absent' }
    },
  }
}

export function serviceExecutorsOf(
  systems: readonly ServiceSystem[],
  client: ExecutorServiceClient,
  deps: ServiceExecutorDeps,
): AccessExecutor[] {
  return systems
    .filter((system) => system.revoke && !SELF_MANAGED_SYSTEMS.has(system.id))
    .map((system) => createServiceExecutor(system, client, deps))
}

export function mergeExecutors(
  own: readonly AccessExecutor[],
  service: readonly AccessExecutor[],
): AccessExecutor[] {
  const taken = new Set(service.map((executor) => executor.systemId))
  return [...own.filter((executor) => !taken.has(executor.systemId)), ...service]
}
