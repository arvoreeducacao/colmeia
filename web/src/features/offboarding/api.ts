import { z } from 'zod'
import { type ExitNumbers, exitNumbersSchema } from '../../../../src/offboarding/numbers-model.js'
import {
  type MergePair,
  type OldReasons,
  oldReasonsSchema,
} from '../../../../src/offboarding/old-reasons-model.js'
import {
  type DecidedBy,
  type ExitReason,
  type ExitSettings,
  type ExitSettingsPatch,
  exitReasonSchema,
  exitSettingsViewSchema,
  type ReasonPatch,
  type RegisteredAsk,
  type RegisteredContact,
  registeredAskSchema,
  registeredContactSchema,
} from '../../../../src/offboarding/register-model.js'
import { type TalkInput, type TalkPage, talkPageSchema } from '../../../../src/offboarding/talk-model.js'
import { ApiError, fetchJsonOr } from '../../api/fetch-json.js'
import { flowsApi } from '../admission/api.js'

export type { DecidedBy, ExitReason, ExitSettings, RegisteredAsk, RegisteredContact, TalkInput, TalkPage }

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
  asks: z.array(registeredAskSchema).default([]),
  contact: registeredContactSchema.nullable().default(null),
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

export class WorkEmailError extends Error {}

export async function confirmContact(
  requestId: string,
  email: string,
  fetcher: typeof fetch = fetch,
): Promise<void> {
  const path = `${detailsPath(requestId)}/contact`
  const response = await fetcher(path, {
    method: 'PUT',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email }),
  })
  if (response.ok) return
  const answer = (await response.json().catch(() => null)) as { error?: string } | null
  if (answer?.error === 'work_email') throw new WorkEmailError()
  throw new ApiError(response.status, path)
}

export class ExitEmailProblem extends Error {
  constructor(readonly code: string) {
    super(`exit e-mail: ${code}`)
  }
}

export async function approveExitEmail(
  requestId: string,
  stepKey: string,
  input: { text: string | null; byHand?: boolean },
  fetcher: typeof fetch = fetch,
): Promise<void> {
  const path = `${detailsPath(requestId)}/emails/${encodeURIComponent(stepKey)}/approve`
  const response = await fetcher(path, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  })
  if (response.ok) return
  const answer = (await response.json().catch(() => null)) as { error?: string } | null
  if (answer?.error) throw new ExitEmailProblem(answer.error)
  throw new ApiError(response.status, path)
}

export async function loadExpectedDays(signal: AbortSignal): Promise<Record<string, string>> {
  try {
    const { days } = await fetchJsonOr(
      `${offboardingApi}/expected`,
      z.object({ days: z.record(z.string(), z.string()) }),
      { signal },
    )
    return days
  } catch {
    return {}
  }
}

const requestPath = (requestId: string) => `${flowsApi}/requests/${encodeURIComponent(requestId)}`

export const approveExitPlan = (requestId: string, fetcher: typeof fetch = fetch) =>
  send(
    `${requestPath(requestId)}/plan/approve`,
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' },
    fetcher,
  )

export const cancelExit = (requestId: string, reason: string, fetcher: typeof fetch = fetch) =>
  send(
    `${requestPath(requestId)}/cancel`,
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ reason }) },
    fetcher,
  )

export const loadTalk = (requestId: string, signal: AbortSignal): Promise<TalkPage> =>
  fetchJsonOr(`${detailsPath(requestId)}/talk`, talkPageSchema, { signal })

export const saveTalk = (requestId: string, input: TalkInput, fetcher: typeof fetch = fetch) =>
  send(
    `${detailsPath(requestId)}/talk`,
    { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) },
    fetcher,
  )

export const leaveTalkOut = (
  requestId: string,
  stepKey: string,
  reason: string,
  fetcher: typeof fetch = fetch,
) =>
  send(
    `${requestPath(requestId)}/steps/${encodeURIComponent(stepKey)}/skip`,
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ reason }) },
    fetcher,
  )

export const loadNumbers = (period: string, signal: AbortSignal): Promise<ExitNumbers> =>
  fetchJsonOr(`${offboardingApi}/numbers?period=${encodeURIComponent(period)}`, exitNumbersSchema, { signal })

const oldReasonsPath = `${offboardingApi}/old-reasons`

export const loadOldReasons = (signal: AbortSignal): Promise<OldReasons> =>
  fetchJsonOr(oldReasonsPath, oldReasonsSchema, { signal })

async function changeOldReasons(path: string, payload: unknown, fetcher: typeof fetch): Promise<OldReasons> {
  const response = await fetcher(`${oldReasonsPath}/${path}`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  })
  if (!response.ok) throw new ApiError(response.status, oldReasonsPath)
  return oldReasonsSchema.parse(await response.json())
}

export const mergeOldReasons = (pairs: readonly MergePair[], fetcher: typeof fetch = fetch) =>
  changeOldReasons('merge', { pairs }, fetcher)

export const undoOldReason = (key: string, fetcher: typeof fetch = fetch) =>
  changeOldReasons('undo', { key }, fetcher)

const reasonsPath = `${offboardingApi}/reasons`

export const loadReasons = async (signal: AbortSignal): Promise<ExitReason[]> =>
  (
    await fetchJsonOr(reasonsPath, z.object({ reasons: z.array(exitReasonSchema) }), {
      signal,
      fallback: import.meta.env.DEV
        ? async () => ({ reasons: (await import('./example.js')).exampleReasons() })
        : undefined,
    })
  ).reasons

const settingsPath = `${offboardingApi}/settings`

export const loadExitSettings = (signal: AbortSignal): Promise<ExitSettings> =>
  fetchJsonOr(settingsPath, exitSettingsViewSchema, {
    signal,
    fallback: import.meta.env.DEV
      ? async () => ({ ownAsks: false, leadersReadReason: false, canChange: true })
      : undefined,
  })

export async function changeExitSettings(
  patch: ExitSettingsPatch,
  fetcher: typeof fetch = fetch,
): Promise<void> {
  const response = await fetcher(settingsPath, {
    method: 'PUT',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(patch),
  })
  if (!response.ok) throw new ApiError(response.status, settingsPath)
}

export class DuplicateReason extends Error {
  constructor(readonly archived: boolean) {
    super('an exit reason with this name already exists')
  }
}

async function writeReason(path: string, method: 'POST' | 'PUT', body: unknown, fetcher: typeof fetch) {
  const response = await fetcher(path, {
    method,
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (response.ok) return
  const answer = (await response.json().catch(() => null)) as { error?: string; archived?: boolean } | null
  if (answer?.error === 'duplicate_name') throw new DuplicateReason(answer.archived === true)
  throw new ApiError(response.status, path)
}

export const createReason = (decidedBy: DecidedBy, name: string, fetcher: typeof fetch = fetch) =>
  writeReason(reasonsPath, 'POST', { decidedBy, name }, fetcher)

export const changeReason = (id: string, patch: ReasonPatch, fetcher: typeof fetch = fetch) =>
  writeReason(`${reasonsPath}/${encodeURIComponent(id)}`, 'PUT', patch, fetcher)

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

async function send(path: string, init: RequestInit, fetcher: typeof fetch): Promise<void> {
  const response = await fetcher(path, { credentials: 'same-origin', ...init })
  if (!response.ok) throw new ApiError(response.status, path)
}

export const chooseMail = (requestId: string, to: string | null, fetcher: typeof fetch = fetch) =>
  send(
    `${detailsPath(requestId)}/mail`,
    { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ to }) },
    fetcher,
  )

export const runMail = (requestId: string, command: 'confirm' | 'done', fetcher: typeof fetch = fetch) =>
  send(`${detailsPath(requestId)}/mail/${command}`, { method: 'POST' }, fetcher)

export const askApprovalAgain = (requestId: string, fetcher: typeof fetch = fetch) =>
  send(`${detailsPath(requestId)}/approval/renew`, { method: 'POST' }, fetcher)

export const filesSchema = z.object({
  name: z.string(),
  deletesFrom: z.string(),
  suggestedBy: z.enum(['ai', 'usage']),
  rows: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      type: z.string(),
      lastUsedAt: z.string().nullable(),
      people: z.array(z.string()),
      others: z.number().int(),
      suggested: z.boolean(),
      kept: z.boolean(),
    }),
  ),
  folder: z.string().nullable(),
  chosenAt: z.string().nullable(),
  chosenByName: z.string().nullable(),
  savedAt: z.string().nullable(),
  canChange: z.boolean(),
})
export type FilesOfLeaver = z.infer<typeof filesSchema>
export type FileRow = FilesOfLeaver['rows'][number]

export const loadFiles = (requestId: string, signal: AbortSignal): Promise<FilesOfLeaver> =>
  fetchJsonOr(`${detailsPath(requestId)}/files`, filesSchema, { signal })

export const chooseFiles = (
  requestId: string,
  choice: { keep: string[]; folder: string | null },
  fetcher: typeof fetch = fetch,
) =>
  send(
    `${detailsPath(requestId)}/files`,
    { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(choice) },
    fetcher,
  )

export const markFilesSaved = (requestId: string, fetcher: typeof fetch = fetch) =>
  send(`${detailsPath(requestId)}/files/saved`, { method: 'POST' }, fetcher)
