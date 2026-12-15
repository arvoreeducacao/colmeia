import { z } from 'zod'
import type { TrialKind } from '../../flows/types.js'
import { type TrialOutcome, type TrialProvider, TrialUnavailableError } from '../ports.js'
import { trialResultSchema } from '../types.js'

export type TrialEndpoint = { url: string; key: string }
export type TrialsConfig = Partial<Record<TrialKind, TrialEndpoint>>

const trialEnv: Record<TrialKind, string> = {
  sales_call: 'RECRUITING_SALES_CALL',
  coding: 'RECRUITING_CODING',
}

export function loadTrialsConfig(env: NodeJS.ProcessEnv = process.env): TrialsConfig {
  const config: TrialsConfig = {}
  for (const [kind, prefix] of Object.entries(trialEnv) as [TrialKind, string][]) {
    const url = env[`${prefix}_URL`]
    const key = env[`${prefix}_KEY`]
    if (!url && !key) continue
    if (!url || !key || key.length < 32 || !/^https?:\/\//.test(url)) {
      throw new Error(`${prefix}_URL and ${prefix}_KEY (32+ characters) go together`)
    }
    config[kind] = { url, key }
  }
  return config
}

export class TrialProviderError extends Error {
  constructor(
    readonly kind: TrialKind,
    readonly status: number,
  ) {
    super(`the ${kind} provider answered ${status}`)
  }
}

const inviteSchema = z.object({
  id: z.string().min(1).max(200),
  link: z.url({ protocol: /^https$/ }),
  expiresAt: z.iso.datetime({ offset: true }),
})

const outcomeSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('pending') }),
  trialResultSchema.extend({ status: z.literal('done'), score: z.number().min(0).max(10) }),
  z.object({ status: z.literal('failed'), reason: z.string().min(1).max(1000) }),
])

export function createHttpTrials(config: TrialsConfig, fetcher: typeof fetch = fetch): TrialProvider {
  const call = async (kind: TrialKind, path: string, init: RequestInit = {}) => {
    const endpoint = config[kind]
    if (!endpoint) throw new TrialUnavailableError(kind)
    const response = await fetcher(`${endpoint.url.replace(/\/+$/, '')}${path}`, {
      ...init,
      headers: { authorization: `Bearer ${endpoint.key}`, 'content-type': 'application/json' },
      signal: AbortSignal.timeout(15_000),
    })
    if (!response.ok) throw new TrialProviderError(kind, response.status)
    return response.json()
  }
  return {
    async invite({ kind, ...candidate }) {
      const invite = inviteSchema.parse(
        await call(kind, '/invites', { method: 'POST', body: JSON.stringify(candidate) }),
      )
      return { externalId: invite.id, link: invite.link, expiresAt: new Date(invite.expiresAt).toISOString() }
    },
    async outcome(kind, externalId): Promise<TrialOutcome> {
      const outcome = outcomeSchema.parse(await call(kind, `/invites/${encodeURIComponent(externalId)}`))
      if (outcome.status !== 'done') return outcome
      const { status, score, ...result } = outcome
      return { status, score: Math.round(score * 10) / 10, result }
    },
  }
}
