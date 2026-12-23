import { z } from 'zod'
import { ExecutorFailure } from '../access/ports.js'
import type { ExitAnswer, ExitAsk, ExitOutcome, ExitPowers } from '../offboarding/exit-desk.js'
import type { UsedFile } from '../offboarding/files.js'
import { cleanDetail, failureOf, type ServiceSender } from './executor-service.js'

const EXITS = '/internal/colmeia/exits'
const TEXT = 'O serviço de acessos respondeu de um jeito inesperado.'

const stateSchema = z.object({
  status: z.enum(['waiting_ok', 'approved', 'refused', 'expired']),
  approvedAt: z.string().nullish(),
  link: z
    .string()
    .max(500)
    .regex(/^https:\/\/[^\s<>|]+$/)
    .nullish()
    .catch(null),
})

const outcomeSchema = z.object({
  outcome: z.enum(['done', 'absent', 'needs_person']),
  detail: z.string().nullish(),
})

const filesSchema = z.object({
  files: z.array(
    z.object({
      id: z.string().min(1).max(200),
      title: z.string(),
      type: z.string(),
      lastUsedAt: z.string(),
      people: z.array(z.object({ email: z.string(), uses: z.number().int() })),
    }),
  ),
})

export function createExitService(send: ServiceSender): ExitPowers {
  const call = async <T>(
    method: 'GET' | 'POST',
    path: string,
    body: unknown,
    schema: z.ZodType<T>,
  ): Promise<T> => {
    const response = await send(method, `${EXITS}${path}`, body === undefined ? '' : JSON.stringify(body))
    if (!response.ok) throw await failureOf(response)
    const parsed = schema.safeParse(await response.json().catch(() => undefined))
    if (!parsed.success) throw new ExecutorFailure('unexpected_answer', TEXT)
    return parsed.data
  }
  const act = async (requestId: string, action: string): Promise<ExitOutcome> => {
    const result = await call('POST', `/${encodeURIComponent(requestId)}/${action}`, undefined, outcomeSchema)
    return { outcome: result.outcome, detail: cleanDetail(result.detail) }
  }
  return {
    async open(ask: ExitAsk): Promise<ExitAnswer> {
      const state = await call('POST', '', ask, stateSchema)
      return { status: state.status, approvedAt: state.approvedAt ?? null, link: state.link ?? null }
    },
    async files(requestId): Promise<UsedFile[]> {
      return (await call('GET', `/${encodeURIComponent(requestId)}/files`, undefined, filesSchema)).files
    },
    closeSlack: (requestId) => act(requestId, 'slack-close'),
    routeMail: (requestId) => act(requestId, 'mail-route'),
    async cancel(requestId) {
      await call(
        'POST',
        `/${encodeURIComponent(requestId)}/cancel`,
        undefined,
        z.object({ status: z.literal('cancelled') }),
      )
    },
  }
}
