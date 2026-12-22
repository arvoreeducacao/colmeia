import { z } from 'zod'
import { ApiError, fetchJsonOr } from '../../api/fetch-json.js'

export const offboardingApi = '/api/offboarding'

const noticeSchema = z.object({
  kind: z.enum(['worked', 'paid', 'none']),
  days: z.number().int(),
  paidDays: z.number().int().default(0),
})
export type Notice = z.input<typeof noticeSchema>

export const detailsSchema = z.object({
  requestId: z.string(),
  person: z.object({ id: z.string(), name: z.string() }),
  exitType: z.string().nullable(),
  reason: z.string().nullable().default(null),
  lastDay: z.string().nullable(),
  notice: noticeSchema.nullable(),
  approved: z.boolean(),
  payBy: z.string().nullable(),
  severance: z.array(z.string()),
  adjust: z.string().nullable().default(null),
  maxWorkedNotice: z.number().int().default(30),
})
export type OffboardingDetails = z.infer<typeof detailsSchema>

export const exitTypes = [
  'Demissão pela empresa',
  'Pedido de demissão',
  'Fim de contrato',
  'Acordo entre as partes',
  'Demissão por justa causa',
] as const

export type ExitPatch = Partial<{
  exitType: (typeof exitTypes)[number]
  lastDay: string
  notice: Notice
}>

const detailsPath = (requestId: string) => `${offboardingApi}/${encodeURIComponent(requestId)}`

export async function loadDetails(
  requestId: string,
  signal: AbortSignal,
): Promise<OffboardingDetails | null> {
  try {
    return await fetchJsonOr(detailsPath(requestId), detailsSchema, { signal })
  } catch {
    return null
  }
}

export async function correctExit(
  requestId: string,
  patch: ExitPatch,
  fetcher: typeof fetch = fetch,
): Promise<OffboardingDetails> {
  const response = await fetcher(`${detailsPath(requestId)}/exit`, {
    method: 'PUT',
    credentials: 'same-origin',
    headers: { accept: 'application/json', 'content-type': 'application/json' },
    body: JSON.stringify(patch),
  })
  if (!response.ok) throw new Error(`correct exit failed: ${response.status}`)
  return detailsSchema.parse(await response.json())
}

export type CutCommand = 'retry' | 'done'

export async function runCut(
  requestId: string,
  system: 'google' | 'slack',
  command: CutCommand,
  fetcher: typeof fetch = fetch,
): Promise<void> {
  const path = `${detailsPath(requestId)}/cutoff/${system}/${command}`
  const response = await fetcher(path, { method: 'POST', credentials: 'same-origin' })
  if (!response.ok) throw new ApiError(response.status, path)
}

async function sendMail(path: string, init: RequestInit, fetcher: typeof fetch): Promise<void> {
  const response = await fetcher(path, { credentials: 'same-origin', ...init })
  if (!response.ok) throw new ApiError(response.status, path)
}

export const chooseMail = (requestId: string, to: string | null, fetcher: typeof fetch = fetch) =>
  sendMail(
    `${detailsPath(requestId)}/mail`,
    { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ to }) },
    fetcher,
  )

export const runMail = (requestId: string, command: 'confirm' | 'done', fetcher: typeof fetch = fetch) =>
  sendMail(`${detailsPath(requestId)}/mail/${command}`, { method: 'POST' }, fetcher)
