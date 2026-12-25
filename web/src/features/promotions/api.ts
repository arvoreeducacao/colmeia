import { z } from 'zod'
import { requestSources } from '../../../../src/flows/model.js'
import type { PayView, PromotionDetails, ProposalPatch } from '../../../../src/promotion/model.js'
import { ApiError, fetchJsonOr } from '../../api/fetch-json.js'
import {
  flowsApi,
  loadAdmission,
  type OpenRequest,
  openRequestSchema,
  type RequestView,
  requestListSchema,
  requestViewSchema,
} from '../admission/api.js'

export type { PayView, PromotionDetails, ProposalPatch }

const promotionApi = '/api/promotion'
const dev = import.meta.env.DEV
const examples = () => import('./example-data.js')

const personRef = z.object({ id: z.string(), name: z.string() })
const place = z.object({
  positionId: z.string().nullable(),
  teamId: z.string().nullable(),
  leaderId: z.string().nullable(),
  seniorityId: z.string().nullable().optional(),
})
const placeNames = z.object({
  position: z.string().nullable(),
  seniority: z.string().nullable(),
  team: z.string().nullable(),
  leader: z.string().nullable(),
})

export const promotionSchema: z.ZodType<PromotionDetails> = z.object({
  requestId: z.string(),
  person: personRef.extend({ startDate: z.string().nullable() }),
  ask: z.object({
    by: personRef.nullable(),
    at: z.string(),
    source: z.enum(requestSources),
    text: z.string(),
  }),
  from: place,
  to: place.nullable(),
  fromNames: placeNames,
  toNames: placeNames.nullable(),
  changes: z.array(z.string()),
  effectiveDate: z.string().nullable(),
  payChange: z.boolean(),
  summary: z.string().nullable(),
  history: z.array(z.object({ date: z.string(), text: z.string() })),
  adjustment: z.string().nullable(),
  approvedBy: personRef.nullable(),
  leadership: personRef.nullable(),
  leadershipDecision: z.enum(['own', 'instead', 'none']),
  canCorrect: z.boolean(),
  status: z.enum(['proposal', 'leadership', 'approved', 'applied', 'done', 'cancelled', 'failed']),
})

export const payViewSchema: z.ZodType<PayView> = z.object({
  current: z.string().nullable(),
  band: z.object({ low: z.string(), high: z.string(), people: z.number() }).nullable(),
})

const promotionPath = (requestId: string) => `${promotionApi}/${encodeURIComponent(requestId)}`
const requestPath = (requestId: string) => `${flowsApi}/requests/${encodeURIComponent(requestId)}`

export const promotionRoute = (requestId: string) => `/promotions/${encodeURIComponent(requestId)}`

export const loadPromotions = (signal: AbortSignal) =>
  fetchJsonOr(`${flowsApi}/requests?kind=position_change`, requestListSchema, {
    signal,
    fallback: dev ? async () => (await examples()).promotionListExample() : undefined,
  })

const openListSchema = z.object({ requests: z.array(openRequestSchema) })

export async function loadOpenPromotions(signal: AbortSignal): Promise<OpenRequest[]> {
  const { requests } = await fetchJsonOr(`${flowsApi}/requests/open`, openListSchema, {
    signal,
    fallback: dev ? async () => (await examples()).openPromotionsExample() : undefined,
  })
  return requests.filter((request) => request.kind === 'position_change')
}

export type PromotionData = { view: RequestView; details: PromotionDetails }

export async function loadPromotion(requestId: string, signal: AbortSignal): Promise<PromotionData> {
  if (dev && (await examples()).isExample(requestId)) return (await examples()).promotionExample(requestId)
  const [view, details] = await Promise.all([
    loadAdmission(requestId, signal),
    fetchJsonOr(promotionPath(requestId), promotionSchema, { signal }),
  ])
  return { view, details }
}

export async function loadPay(requestId: string, signal: AbortSignal): Promise<PayView> {
  if (dev && (await examples()).isExample(requestId)) return (await examples()).payExample()
  return fetchJsonOr(`${promotionPath(requestId)}/pay`, payViewSchema, { signal })
}

async function send<Schema extends z.ZodType>(
  method: 'POST' | 'PUT',
  path: string,
  schema: Schema,
  payload: unknown,
  fetcher: typeof fetch,
): Promise<z.infer<Schema>> {
  const response = await fetcher(path, {
    method,
    credentials: 'same-origin',
    headers: { accept: 'application/json', 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  })
  if (!response.ok) throw new ApiError(response.status, path)
  return schema.parse(await response.json())
}

const opened = z.object({ request: z.object({ id: z.string() }) })

export async function openPromotion(
  personId: string,
  text: string,
  fetcher: typeof fetch = fetch,
): Promise<string> {
  const { request } = await send(
    'POST',
    `${flowsApi}/requests`,
    opened,
    { kind: 'position_change', personId, text },
    fetcher,
  )
  return request.id
}

export const draftProposal = (requestId: string, fetcher: typeof fetch = fetch) =>
  send('POST', `${requestPath(requestId)}/plan/approve`, requestViewSchema, {}, fetcher)

export const cancelPromotion = (requestId: string, reason: string, fetcher: typeof fetch = fetch) =>
  send('POST', `${requestPath(requestId)}/cancel`, z.unknown(), { reason }, fetcher)

export const correctProposal = (requestId: string, patch: ProposalPatch, fetcher: typeof fetch = fetch) =>
  send('PUT', `${promotionPath(requestId)}/proposal`, promotionSchema, patch, fetcher)

export const saveSalary = (requestId: string, salary: string, fetcher: typeof fetch = fetch) =>
  send('PUT', `${promotionPath(requestId)}/salary`, z.object({ salary: z.string() }), { salary }, fetcher)
