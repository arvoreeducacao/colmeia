import { z } from 'zod'
import { fetchJsonOr } from '../../api/fetch-json.js'

export const listeningApi = '/api/listening'

const statusSchema = z.enum(['received', 'in_review', 'closed'])
export type ReportStatus = z.infer<typeof statusSchema>

const channelSchema = z.enum(['slack', 'web'])
export type ReportChannel = z.infer<typeof channelSchema>

const authorSchema = z.enum(['reporter', 'recipient'])

const personBriefSchema = z.object({ id: z.string(), name: z.string() })
export type PersonBrief = z.infer<typeof personBriefSchema>

export const reportSummarySchema = z.object({
  id: z.string(),
  protocol: z.string(),
  channel: channelSchema,
  identified: z.boolean(),
  status: statusSchema,
  receivedOn: z.string(),
  closedAt: z.string().nullable(),
  messages: z.number().int(),
  lastMessageAt: z.string().nullable(),
  lastMessageFrom: authorSchema.nullable(),
})
export type ReportSummary = z.infer<typeof reportSummarySchema>

const reportListSchema = z.array(reportSummarySchema)

export const reportsPath = `${listeningApi}/reports`

const dev = import.meta.env.DEV
const examples = () => import('./example-data.js')

export function loadReports(signal: AbortSignal): Promise<ReportSummary[]> {
  return fetchJsonOr(reportsPath, reportListSchema, {
    signal,
    fallback: dev ? async () => (await examples()).exampleReports() : undefined,
  })
}

const messageSchema = z.object({
  id: z.string(),
  author: authorSchema,
  person: personBriefSchema.nullable(),
  text: z.string(),
  at: z.string(),
  sealed: z.string().nullable().optional(),
  envelope: z.string().nullable().optional(),
})
export type ReportMessage = z.infer<typeof messageSchema>

const openingSchema = z.object({
  person: personBriefSchema.nullable(),
  about: personBriefSchema.nullable().default(null),
  purpose: z.string(),
  allowed: z.boolean(),
  at: z.string(),
})
export type ReportOpening = z.infer<typeof openingSchema>

const sealedFieldSchema = z.object({ ciphertext: z.string(), envelope: z.string().nullable() })

const holdersSchema = z.object({
  keyId: z.string().nullable(),
  recipients: z.array(z.object({ keyId: z.string(), personId: z.string(), publicKey: z.string() })),
  recovery: z.object({ id: z.string(), publicKey: z.string() }).nullable(),
  reporter: z.object({ id: z.string(), publicKey: z.string() }).nullable(),
})
export type ReportHolders = z.infer<typeof holdersSchema>

export const reportDetailSchema = reportSummarySchema
  .omit({ messages: true, lastMessageAt: true, lastMessageFrom: true })
  .extend({
    reporter: personBriefSchema.nullable(),
    content: z.string(),
    sealed: z
      .object({ content: sealedFieldSchema.nullable(), reporter: sealedFieldSchema.nullable() })
      .optional(),
    holders: holdersSchema.optional(),
    involved: z.array(personBriefSchema).default([]),
    messages: z.array(messageSchema),
    openings: z.array(openingSchema),
  })
export type ReportDetail = z.infer<typeof reportDetailSchema>

export const reportPath = (id: string) => `${reportsPath}/${encodeURIComponent(id)}`

export const loadReport = (id: string) => (signal: AbortSignal) =>
  fetchJsonOr(reportPath(id), reportDetailSchema, {
    signal,
    fallback: dev ? async () => (await examples()).exampleReport(id) : undefined,
  })

export const MAX_REPLY_LENGTH = 5000

export class ListeningRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | null,
  ) {
    super(`listening request failed with ${status}`)
  }
}

async function post(path: string, payload: unknown, fetcher: typeof fetch): Promise<ReportDetail> {
  const response = await fetcher(path, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { accept: 'application/json', 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  })
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: unknown } | null
    throw new ListeningRequestError(response.status, typeof body?.error === 'string' ? body.error : null)
  }
  return reportDetailSchema.parse(await response.json())
}

export const replyToReport = (id: string, text: string, fetcher: typeof fetch = fetch) =>
  post(`${reportPath(id)}/messages`, { text }, fetcher)

export const setReportStatus = (id: string, status: 'in_review' | 'closed', fetcher: typeof fetch = fetch) =>
  post(`${reportPath(id)}/status`, { status }, fetcher)

const recipientChangeSchema = z.object({
  person: personBriefSchema.nullable(),
  change: z.enum(['added', 'removed']),
  changedBy: personBriefSchema.nullable(),
  changedAt: z.string(),
})
export type RecipientChange = z.infer<typeof recipientChangeSchema>

const recipientSchema = personBriefSchema
  .extend({ key: z.object({ fingerprint: z.string() }).nullable().optional() })
  .nullable()

export const recipientsSchema = z.object({
  recipients: z.array(recipientSchema),
  changes: z.array(recipientChangeSchema),
  canManage: z.boolean(),
})
export type Recipients = z.infer<typeof recipientsSchema>

export const recipientsPath = `${listeningApi}/recipients`

export function loadRecipients(signal: AbortSignal): Promise<Recipients> {
  return fetchJsonOr(recipientsPath, recipientsSchema, {
    signal,
    fallback: dev ? async () => (await examples()).exampleRecipientList() : undefined,
  })
}

async function changeRecipient(method: 'PUT' | 'DELETE', personId: string, fetcher: typeof fetch) {
  const response = await fetcher(`${recipientsPath}/${encodeURIComponent(personId)}`, {
    method,
    credentials: 'same-origin',
    headers: { accept: 'application/json' },
  })
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: unknown } | null
    throw new ListeningRequestError(response.status, typeof body?.error === 'string' ? body.error : null)
  }
  return recipientsSchema.parse(await response.json())
}

export const addRecipient = (personId: string, fetcher: typeof fetch = fetch) =>
  changeRecipient('PUT', personId, fetcher)

export const removeRecipient = (personId: string, fetcher: typeof fetch = fetch) =>
  changeRecipient('DELETE', personId, fetcher)

export const involvedSchema = z.object({ involved: z.array(personBriefSchema) })

export const peopleChoicesPath = `${listeningApi}/people`

export const loadPeopleChoices = (signal: AbortSignal) =>
  fetchJsonOr(peopleChoicesPath, z.array(personBriefSchema), {
    signal,
    fallback: dev ? async () => (await examples()).examplePeopleChoices() : undefined,
  })

async function send<Schema extends z.ZodType>(
  method: 'PUT' | 'DELETE' | 'POST',
  path: string,
  schema: Schema,
  fetcher: typeof fetch,
): Promise<z.infer<Schema>> {
  const response = await fetcher(path, {
    method,
    credentials: 'same-origin',
    headers: { accept: 'application/json' },
  })
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: unknown } | null
    throw new ListeningRequestError(response.status, typeof body?.error === 'string' ? body.error : null)
  }
  return schema.parse(await response.json())
}

const involvedPath = (reportId: string, personId: string) =>
  `${reportPath(reportId)}/people/${encodeURIComponent(personId)}`

export const addInvolved = (reportId: string, personId: string, fetcher: typeof fetch = fetch) =>
  send('PUT', involvedPath(reportId, personId), involvedSchema, fetcher)

export const removeInvolved = (reportId: string, personId: string, fetcher: typeof fetch = fetch) =>
  send('DELETE', involvedPath(reportId, personId), involvedSchema, fetcher)

const sealedFindingSchema = z.object({
  subject: z.object({ kind: z.literal('case'), id: z.string(), field: z.string() }),
  ciphertext: z.string(),
  keyId: z.string().nullable(),
  envelope: z.string().nullable(),
})

const contextFindingSchema = z.object({
  id: z.string(),
  kind: z.enum(['meeting', 'direct']),
  heldAt: z.string(),
  atSecond: z.number().nullable(),
  link: z.string().nullable(),
  sealed: sealedFindingSchema,
})
export type ContextFinding = z.infer<typeof contextFindingSchema>

export const contextSchema = z.object({
  searchedAt: z.string(),
  searchedBy: personBriefSchema.nullable(),
  days: z.number().int(),
  results: z.array(z.object({ person: personBriefSchema, findings: z.array(contextFindingSchema) })),
})
export type ContextSearch = z.infer<typeof contextSchema>

export const searchContext = (reportId: string, fetcher: typeof fetch = fetch) =>
  send('POST', `${reportPath(reportId)}/context`, contextSchema, fetcher)
