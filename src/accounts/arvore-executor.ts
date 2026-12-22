import { z } from 'zod'
import { type AccessExecutor, DAILY_LIMIT, ExecutorFailure } from '../access/ports.js'
import { getJson, httpsBase, READ_TIMEOUT_MS } from './http.js'

export type ArvoreExecutorConfig = { baseUrl: string; writeKey: string; readKey: string | null }

const adminsSchema = z.object({
  admins: z.array(z.object({ userId: z.number(), email: z.string() })),
})
const createdSchema = z.object({
  userId: z.union([z.number(), z.string()]),
  email: z.string(),
  created: z.boolean(),
})
const deactivatedSchema = z.object({ changed: z.boolean() })

export function arvoreExecutorConfigOf(env: NodeJS.ProcessEnv): ArvoreExecutorConfig | null {
  const { ARVORE_API_URL, ARVORE_ADMIN_WRITE_KEY, ARVORE_API_KEY } = env
  if (!ARVORE_API_URL || !ARVORE_ADMIN_WRITE_KEY) return null
  return {
    baseUrl: httpsBase(ARVORE_API_URL, 'ARVORE_API_URL'),
    writeKey: ARVORE_ADMIN_WRITE_KEY,
    readKey: ARVORE_API_KEY || null,
  }
}

const limitReasons: Record<number, [string, string]> = {
  429: [
    DAILY_LIMIT,
    'A plataforma já atendeu o limite de pessoas das últimas 24 horas. Nada foi feito: tente amanhã ou chame a engenharia.',
  ],
  503: [
    'daily_limit_unavailable',
    'A plataforma não conseguiu conferir o limite do dia, então nada foi feito. Tente de novo em alguns minutos.',
  ],
}

const grantReasons: Record<number, [string, string]> = {
  ...limitReasons,
  400: ['email_outside_domain', 'O e-mail de trabalho não é do domínio da empresa na plataforma.'],
  401: ['key_refused', 'A plataforma recusou a chave de escrita da Colmeia.'],
  403: ['key_refused', 'A plataforma recusou a chave de escrita da Colmeia.'],
  409: ['not_staff_or_left', 'A conta na plataforma não é de equipe ou é de quem já saiu.'],
}

const revokeReasons: Record<number, [string, string]> = {
  ...limitReasons,
  401: ['key_refused', 'A plataforma recusou a chave de escrita da Colmeia.'],
  403: ['key_refused', 'A plataforma recusou a chave de escrita da Colmeia.'],
  409: ['never_left_admin', 'A conta na plataforma não é de administrador ou nunca saiu da equipe.'],
  423: [
    'protected_account',
    'Esta conta é protegida na plataforma. Nada foi feito: a engenharia precisa cuidar à mão.',
  ],
}

function failureOf(status: number, reasons: Record<number, [string, string]>): ExecutorFailure {
  const known = reasons[status]
  if (known) return new ExecutorFailure(known[0], known[1])
  return new ExecutorFailure('platform_error', `A plataforma respondeu com erro (${status}).`)
}

export function createArvoreExecutor(
  config: ArvoreExecutorConfig,
  fetcher: typeof fetch = fetch,
): AccessExecutor {
  const post = async (path: string, body: unknown) => {
    let response: Response
    try {
      response = await fetcher(`${config.baseUrl}${path}`, {
        method: 'POST',
        headers: {
          accept: 'application/json',
          'content-type': 'application/json',
          'x-api-key': config.writeKey,
        },
        body: JSON.stringify(body),
        redirect: 'manual',
        signal: AbortSignal.timeout(READ_TIMEOUT_MS),
      })
    } catch {
      throw new ExecutorFailure('platform_unreachable', 'Não deu para falar com a plataforma.')
    }
    return response
  }

  const answer = async <T extends z.ZodType>(response: Response, schema: T): Promise<z.infer<T>> => {
    const parsed = schema.safeParse(await response.json().catch(() => undefined))
    if (!parsed.success) {
      throw new ExecutorFailure('unexpected_answer', 'A plataforma respondeu de um jeito inesperado.')
    }
    return parsed.data
  }

  const findUserId = async (email: string): Promise<string | null> => {
    const key = config.readKey ?? config.writeKey
    let admins: z.infer<typeof adminsSchema>['admins']
    try {
      const { data } = await getJson({
        system: 'arvore',
        step: 'admins',
        url: `${config.baseUrl}/internal/colmeia/admins`,
        headers: { 'x-api-key': key },
        schema: adminsSchema,
        fetcher,
      })
      admins = data.admins
    } catch {
      throw new ExecutorFailure('lookup_failed', 'Não deu para consultar a conta na plataforma.')
    }
    const wanted = email.toLowerCase()
    const found = admins.find((admin) => admin.email.toLowerCase() === wanted)
    return found ? String(found.userId) : null
  }

  return {
    systemId: 'arvore',

    async grant(person) {
      const response = await post('/internal/colmeia/admins', {
        email: person.workEmail,
        name: person.name,
      })
      if (!response.ok) throw failureOf(response.status, grantReasons)
      const created = await answer(response, createdSchema)
      return { outcome: created.created ? 'created' : 'existing', accountRef: String(created.userId) }
    },

    async revoke(person, grant) {
      const userId = grant.accountRef ?? (await findUserId(person.workEmail))
      if (!userId) return { outcome: 'absent' }
      const response = await post(`/internal/colmeia/admins/${encodeURIComponent(userId)}/deactivate`, {})
      if (response.status === 404) return { outcome: 'absent' }
      if (!response.ok) throw failureOf(response.status, revokeReasons)
      const result = await answer(response, deactivatedSchema)
      return { outcome: result.changed ? 'removed' : 'absent' }
    },
  }
}
