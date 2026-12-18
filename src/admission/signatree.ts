import { z } from 'zod'

export type SignatreeConfig = {
  baseUrl: string
  apiKey: string
  access: { clientId: string; clientSecret: string } | null
  templates: Partial<Record<ContractKind, string>>
}

export type ContractKind = 'clt' | 'pj' | 'internship' | 'temporary'

export const envelopeStates = [
  'draft',
  'sent',
  'viewed',
  'fields_filled',
  'signed',
  'completed',
  'declined',
  'voided',
  'expired',
] as const

export type EnvelopeState = (typeof envelopeStates)[number]

const envelopeSchema = z.object({
  envelope_id: z.string(),
  state: z.enum(envelopeStates),
  completed_at: z.string().nullable().optional(),
})

export type Envelope = { id: string; state: EnvelopeState; completedAt: string | null }

export type NewEnvelope = {
  title: string
  templateId: string
  variables: Record<string, string>
  signer: { name: string; email: string }
  externalReference: string
}

export type Signatree = {
  create(input: NewEnvelope, idempotencyKey: string): Promise<Envelope>
  send(envelopeId: string, idempotencyKey: string): Promise<Envelope>
  get(envelopeId: string): Promise<Envelope>
}

export class SignatreeError extends Error {
  constructor(
    readonly step: string,
    readonly status: number,
  ) {
    super(`signatree ${step} failed with status ${status}`)
    this.name = 'SignatreeError'
  }
}

export function loadSignatreeConfig(env: NodeJS.ProcessEnv = process.env): SignatreeConfig | undefined {
  const { SIGNATREE_BASE_URL, SIGNATREE_API_KEY } = env
  if (!SIGNATREE_BASE_URL || !SIGNATREE_API_KEY) return undefined
  if (!SIGNATREE_BASE_URL.startsWith('https://')) throw new Error('SIGNATREE_BASE_URL must be https')
  const id = env.SIGNATREE_ACCESS_CLIENT_ID
  const secret = env.SIGNATREE_ACCESS_CLIENT_SECRET
  if (Boolean(id) !== Boolean(secret))
    throw new Error('set SIGNATREE_ACCESS_CLIENT_ID and SIGNATREE_ACCESS_CLIENT_SECRET together')
  const templates: SignatreeConfig['templates'] = {}
  for (const kind of ['clt', 'pj', 'internship', 'temporary'] as const) {
    const value = env[`SIGNATREE_TEMPLATE_${kind.toUpperCase()}`]
    if (value) templates[kind] = value
  }
  return {
    baseUrl: SIGNATREE_BASE_URL.replace(/\/+$/, ''),
    apiKey: SIGNATREE_API_KEY,
    access: id && secret ? { clientId: id, clientSecret: secret } : null,
    templates,
  }
}

const toEnvelope = (body: unknown): Envelope => {
  const parsed = envelopeSchema.parse(body)
  return { id: parsed.envelope_id, state: parsed.state, completedAt: parsed.completed_at ?? null }
}

export function createSignatree(config: SignatreeConfig, fetcher: typeof fetch = fetch): Signatree {
  const call = async (step: string, path: string, init: RequestInit & { idempotencyKey?: string } = {}) => {
    const { idempotencyKey, ...rest } = init
    const response = await fetcher(`${config.baseUrl}/v1${path}`, {
      ...rest,
      headers: {
        authorization: `Bearer ${config.apiKey}`,
        accept: 'application/json',
        ...(rest.body ? { 'content-type': 'application/json' } : {}),
        ...(idempotencyKey ? { 'idempotency-key': idempotencyKey } : {}),
        ...(config.access
          ? {
              'cf-access-client-id': config.access.clientId,
              'cf-access-client-secret': config.access.clientSecret,
            }
          : {}),
      },
      redirect: 'manual',
      signal: AbortSignal.timeout(20_000),
    })
    if (!response.ok) throw new SignatreeError(step, response.status)
    return toEnvelope(await response.json())
  }
  return {
    create: (input, idempotencyKey) =>
      call('create', '/envelopes', {
        method: 'POST',
        idempotencyKey,
        body: JSON.stringify({
          title: input.title,
          template_id: input.templateId,
          variables: input.variables,
          recipients: [{ name: input.signer.name, email: input.signer.email }],
          external_reference: input.externalReference,
        }),
      }),
    send: (envelopeId, idempotencyKey) =>
      call('send', `/envelopes/${encodeURIComponent(envelopeId)}/send`, { method: 'POST', idempotencyKey }),
    get: (envelopeId) => call('read', `/envelopes/${encodeURIComponent(envelopeId)}`),
  }
}
