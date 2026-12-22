import { z } from 'zod'
import { documentStatuses, recordSchema } from '../../../../src/admission/model.js'
import { flowStepSchema, requestStatuses, stepStatuses } from '../../../../src/flows/model.js'
import { ApiError, fetchJsonOr } from '../../api/fetch-json.js'

export const flowsApi = '/api/flows'
export const admissionApi = '/api/admission'

const flowOwner = z.enum(['agent', 'people_team', 'leader', 'payroll', 'person'])
const flowApprover = z.enum(['people_team', 'leader', 'payroll'])

export const admissionRequestSchema = z.object({
  id: z.string(),
  kind: z.string(),
  title: z.string(),
  personId: z.string().nullable(),
  requestedBy: z.string().nullish(),
  status: z.enum(requestStatuses),
  anchorDate: z.string().nullable(),
  error: z.string().nullable(),
  createdAt: z.string(),
  closedAt: z.string().nullable(),
  waitingOn: z.array(flowOwner).default([]),
  waitingSteps: z
    .array(z.object({ owner: flowOwner, name: z.string(), dueDate: z.string().nullable() }))
    .default([]),
})
export type AdmissionRequest = z.infer<typeof admissionRequestSchema>

export const stepViewSchema = z.object({
  key: z.string(),
  position: z.number(),
  definition: flowStepSchema,
  owner: flowOwner,
  approval: flowApprover.nullable(),
  status: z.enum(stepStatuses),
  dueDate: z.string().nullable(),
  note: z.string().nullable(),
  output: z.unknown(),
  assigneeId: z.string().nullish(),
  canAct: z.boolean(),
  canDecide: z.boolean(),
})
export type StepView = z.infer<typeof stepViewSchema>

export const requestViewSchema = z.object({
  request: admissionRequestSchema,
  template: z.object({ id: z.string(), name: z.string(), version: z.number() }).nullable(),
  steps: z.array(stepViewSchema),
  canDecidePlan: z.boolean().optional(),
})
export type RequestView = z.infer<typeof requestViewSchema>

export const requestListSchema = z.object({ requests: z.array(admissionRequestSchema) })

export const recordViewSchema = z.object({
  status: z.enum(stepStatuses),
  editable: z.boolean(),
  record: recordSchema,
  missing: z.array(z.string()),
  personId: z.string().nullable(),
})
export type RecordView = z.infer<typeof recordViewSchema>
export type AdmissionRecord = RecordView['record']

export const documentRowSchema = z.object({
  key: z.string(),
  name: z.string(),
  tier: z.enum(['personal', 'health']),
  required: z.boolean(),
  status: z.enum(documentStatuses),
  issue: z.string().nullable(),
  at: z.string().nullable(),
})
export type DocumentRow = z.infer<typeof documentRowSchema>

export const documentListSchema = z.object({ documents: z.array(documentRowSchema) })

export const meetingSchema = z.object({
  key: z.string(),
  title: z.string(),
  startsAt: z.string(),
  endsAt: z.string(),
  hostId: z.string(),
  movedFrom: z.string().nullable(),
})
export type BookedMeeting = z.infer<typeof meetingSchema>

const meetingsOutput = z.object({ meetings: z.array(meetingSchema) })

export function bookedMeetings(output: unknown): BookedMeeting[] {
  const parsed = meetingsOutput.safeParse(output)
  return parsed.success ? parsed.data.meetings : []
}

const examples = () => import('./example-data.js')
const dev = import.meta.env.DEV

const requestPath = (requestId: string) => `${flowsApi}/requests/${encodeURIComponent(requestId)}`
const admissionPath = (requestId: string) => `${admissionApi}/${encodeURIComponent(requestId)}`

export const loadAdmissions = (signal: AbortSignal) =>
  fetchJsonOr(`${flowsApi}/requests?kind=admission`, requestListSchema, {
    signal,
    fallback: dev ? async () => (await examples()).admissionListExample() : undefined,
  })

export const loadOffboardings = (signal: AbortSignal) =>
  fetchJsonOr(`${flowsApi}/requests?kind=offboarding`, requestListSchema, {
    signal,
    fallback: dev ? async () => ({ requests: [] }) : undefined,
  })

export const openRequestSchema = admissionRequestSchema.extend({
  steps: z.array(stepViewSchema),
  canDecidePlan: z.boolean(),
})
export type OpenRequest = z.infer<typeof openRequestSchema>

export const loadOpenRequests = (signal: AbortSignal) =>
  fetchJsonOr(`${flowsApi}/requests/open`, z.object({ requests: z.array(openRequestSchema) }), {
    signal,
    fallback: dev
      ? async () => {
          const data = await examples()
          return {
            requests: data
              .admissionListExample()
              .requests.filter((request) => request.closedAt === null)
              .map((request) => {
                const view = data.admissionViewExample(request.id)
                return { ...request, steps: view.steps, canDecidePlan: view.canDecidePlan ?? true }
              }),
          }
        }
      : undefined,
  })

export const loadAdmission = (requestId: string, signal: AbortSignal) =>
  fetchJsonOr(requestPath(requestId), requestViewSchema, {
    signal,
    fallback: dev ? async () => (await examples()).admissionViewExample(requestId) : undefined,
  })

const hidden = new Set([403, 404])

export async function loadRecord(requestId: string, signal: AbortSignal): Promise<RecordView | null> {
  try {
    return await fetchJsonOr(`${admissionPath(requestId)}/record`, recordViewSchema, {
      signal,
      fallback: dev ? async () => (await examples()).recordExample(requestId) : undefined,
    })
  } catch (error) {
    if (error instanceof ApiError && hidden.has(error.status)) return null
    throw error
  }
}

export async function loadDocuments(requestId: string, signal: AbortSignal): Promise<DocumentRow[] | null> {
  try {
    const list = await fetchJsonOr(`${admissionPath(requestId)}/documents`, documentListSchema, {
      signal,
      fallback: dev ? async () => ({ documents: (await examples()).documentsExample(requestId) }) : undefined,
    })
    return list.documents
  } catch (error) {
    if (error instanceof ApiError && hidden.has(error.status)) return null
    throw error
  }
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

export const saveRecord = (
  requestId: string,
  patch: Partial<AdmissionRecord>,
  fetcher: typeof fetch = fetch,
) => send('PUT', `${admissionPath(requestId)}/record`, recordViewSchema, patch, fetcher)

export const fillGap = (
  requestId: string,
  gap: { leaderId: string } | { positionId: string; seniorityId?: string | null },
  fetcher: typeof fetch = fetch,
) => send('PUT', `${admissionPath(requestId)}/gap`, z.object({ ok: z.literal(true) }), gap, fetcher)

export type StepCommand = 'approve' | 'complete' | 'retry'

export const runStep = (
  requestId: string,
  stepKey: string,
  command: StepCommand,
  fetcher: typeof fetch = fetch,
  payload: { confirmed?: boolean } = {},
) =>
  send(
    'POST',
    `${requestPath(requestId)}/steps/${encodeURIComponent(stepKey)}/${command}`,
    requestViewSchema,
    payload,
    fetcher,
  )

export const rejectStep = (
  requestId: string,
  stepKey: string,
  reason: string,
  fetcher: typeof fetch = fetch,
) =>
  send(
    'POST',
    `${requestPath(requestId)}/steps/${encodeURIComponent(stepKey)}/reject`,
    requestViewSchema,
    { reason },
    fetcher,
  )

export type DirectAdmission = {
  name: string
  email: string
  phone: string | null
  title: string
  positionId: string | null
  seniorityId: string | null
  contract: 'clt' | 'pj' | 'internship' | 'temporary'
  startDate: string | null
  leaderId: string
}

export const startDirectAdmission = (input: DirectAdmission, fetcher: typeof fetch = fetch) =>
  send('POST', `${admissionApi}/direct`, z.object({ requestId: z.string() }), input, fetcher)

export const newLink = (requestId: string, fetcher: typeof fetch = fetch) =>
  send('POST', `${admissionPath(requestId)}/link`, z.object({ link: z.string() }), {}, fetcher)

export type DocumentFile =
  { status: 'ok'; file: Blob } | { status: 'payroll_only' } | { status: 'missing' } | { status: 'failed' }

const fromApi = (response: Response) =>
  response.status < 500 && !(response.headers.get('content-type') ?? '').startsWith('text/html')

export async function openDocument(
  requestId: string,
  key: string,
  fetcher: typeof fetch = fetch,
  example: (() => Promise<DocumentFile>) | undefined = dev
    ? async () => (await examples()).documentFileExample(requestId, key)
    : undefined,
): Promise<DocumentFile> {
  try {
    const response = await fetcher(`${admissionPath(requestId)}/documents/${encodeURIComponent(key)}`, {
      credentials: 'same-origin',
    })
    if (example && !fromApi(response)) return example()
    if (response.status === 403) return { status: 'payroll_only' }
    if (response.status === 404) return { status: 'missing' }
    if (!response.ok) return { status: 'failed' }
    return { status: 'ok', file: await response.blob() }
  } catch {
    return example ? example() : { status: 'failed' }
  }
}

export const journeyViewSchema = z.object({
  messages: z.array(z.object({ key: z.string(), name: z.string(), sentAt: z.string(), text: z.string() })),
  checkins: z.array(z.object({ requestId: z.string(), key: z.string(), name: z.string() })),
  questions: z.array(z.object({ key: z.string(), kind: z.enum(['scale', 'open']), text: z.string() })),
})
export type JourneyView = z.infer<typeof journeyViewSchema>

export const loadJourney = (signal: AbortSignal) =>
  fetchJsonOr(`${admissionApi}/me/journey`, journeyViewSchema, {
    signal,
    fallback: dev ? async () => (await examples()).journeyExample() : undefined,
  })

export const answerCheckin = (
  requestId: string,
  key: string,
  answers: { values: Record<string, number>; text: string | null },
  fetcher: typeof fetch = fetch,
) =>
  send(
    'POST',
    `${admissionApi}/me/checkins/${encodeURIComponent(requestId)}/${encodeURIComponent(key)}`,
    z.object({ ok: z.literal(true) }),
    answers,
    fetcher,
  )

export const approveJourneyStep = (
  requestId: string,
  key: string,
  text: string | null,
  fetcher: typeof fetch = fetch,
) =>
  send(
    'POST',
    `${admissionPath(requestId)}/journey/${encodeURIComponent(key)}/approve`,
    z.object({ ok: z.literal(true) }),
    { text },
    fetcher,
  )
