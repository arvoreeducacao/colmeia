import { z } from 'zod'
import { envelopeSchema, keyWrapSchema, subjectSchema } from '../../../../src/e2e/index.js'
import { ListeningRequestError, listeningApi } from './api.js'

const holderKindSchema = z.enum(['recipient', 'recovery', 'reporter', 'channel'])
const personBriefSchema = z.object({ id: z.string(), name: z.string() })

const wrapViewSchema = keyWrapSchema.and(z.object({ id: z.string(), createdAt: z.string() }))

export const keyStatusSchema = z.object({
  key: z
    .object({
      id: z.string(),
      publicKey: z.string(),
      fingerprint: z.string(),
      createdAt: z.string(),
      wraps: z.array(wrapViewSchema),
    })
    .nullable(),
  recovery: z.object({ id: z.string(), publicKey: z.string(), fingerprint: z.string() }).nullable(),
  request: z
    .object({ id: z.string(), keyId: z.string(), publicKey: z.string(), createdAt: z.string() })
    .nullable(),
})
export type KeyStatus = z.infer<typeof keyStatusSchema>

const targetSchema = z.object({ kind: holderKindSchema, id: z.string(), publicKey: z.string() })

export const pendingGrantsSchema = z.object({
  keyId: z.string().nullable(),
  grants: z.array(z.object({ subject: subjectSchema, viewerEnvelope: z.string(), target: targetSchema })),
})
export type PendingGrants = z.infer<typeof pendingGrantsSchema>

export const grantResultSchema = z.object({ created: z.number().int(), skipped: z.number().int() })

export const recoverySchema = z.object({
  holder: personBriefSchema.nullable(),
  canManage: z.boolean(),
  isHolder: z.boolean(),
  key: z
    .object({
      id: z.string(),
      publicKey: z.string(),
      fingerprint: z.string(),
      uses: z.number().int(),
      createdAt: z.string(),
    })
    .nullable(),
  requests: z.array(
    z.object({
      id: z.string(),
      person: personBriefSchema.nullable(),
      keyId: z.string(),
      publicKey: z.string(),
      fingerprint: z.string(),
      device: z.string().nullable(),
      createdAt: z.string(),
    }),
  ),
})
export type Recovery = z.infer<typeof recoverySchema>

export const recoveryMaterialSchema = z.object({
  request: z.object({
    id: z.string(),
    person: personBriefSchema.nullable(),
    keyId: z.string(),
    publicKey: z.string(),
    fingerprint: z.string(),
  }),
  recoveryKeyId: z.string(),
  items: z.array(z.object({ subject: subjectSchema, wrapped: z.string() })),
})

export const caseListSchema = z.array(
  z.object({ id: z.string(), openedOn: z.string(), source: z.string().nullable() }),
)

export const caseDetailSchema = z.object({
  id: z.string(),
  openedOn: z.string(),
  source: z.string().nullable(),
  subject: subjectSchema,
  ciphertext: z.string(),
  keyId: z.string().nullable(),
  envelope: z.string().nullable(),
  audio: z.object({ id: z.string(), size: z.number(), contentType: z.string() }).nullable().optional(),
})
export type CaseDetail = z.infer<typeof caseDetailSchema>

const channelHoldersSchema = z.object({
  recipients: z.array(z.object({ keyId: z.string(), publicKey: z.string() })),
  recovery: z.object({ id: z.string(), publicKey: z.string() }).nullable(),
})

export const channelKeySchema = z.object({
  key: z
    .object({
      id: z.string(),
      publicKey: z.string(),
      fingerprint: z.string(),
      createdAt: z.string(),
      subject: subjectSchema,
      ciphertext: z.string(),
      envelope: z.string().nullable(),
    })
    .nullable(),
  holders: channelHoldersSchema.nullable(),
})
export type ChannelKeyStatus = z.infer<typeof channelKeySchema>

export const caseAudioSchema = z.object({
  audioId: z.string(),
  subject: subjectSchema,
  size: z.number(),
  contentType: z.string(),
  keyId: z.string().nullable(),
  envelope: z.string().nullable(),
  channel: z
    .object({
      id: z.string(),
      subject: subjectSchema,
      ciphertext: z.string(),
      envelope: z.string().nullable(),
      audioEnvelope: z.string(),
    })
    .nullable(),
  holders: channelHoldersSchema.nullable(),
})
export type CaseAudio = z.infer<typeof caseAudioSchema>

export const sealedReplySchema = z.object({
  id: z.string(),
  sealed: z.string(),
  envelopes: z.array(envelopeSchema),
  reporterPersonId: z.string().optional(),
})
export type SealedReply = z.infer<typeof sealedReplySchema>

async function send<Schema extends z.ZodType>(
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  path: string,
  schema: Schema,
  body: unknown,
  fetcher: typeof fetch,
): Promise<z.infer<Schema>> {
  const response = await fetcher(`${listeningApi}${path}`, {
    method,
    credentials: 'same-origin',
    headers: {
      accept: 'application/json',
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!response.ok) {
    const failure = (await response.json().catch(() => null)) as { error?: unknown } | null
    throw new ListeningRequestError(
      response.status,
      typeof failure?.error === 'string' ? failure.error : null,
    )
  }
  return schema.parse(await response.json())
}

export const loadKeyStatus = (fetcher: typeof fetch = fetch) =>
  send('GET', '/keys/me', keyStatusSchema, undefined, fetcher)

export const registerKey = (
  input: { keyId: string; publicKey: string; wrap: z.infer<typeof keyWrapSchema>; replace?: boolean },
  fetcher: typeof fetch = fetch,
) => send('PUT', '/keys/me', keyStatusSchema, input, fetcher)

export const addKeyWrap = (wrap: z.infer<typeof keyWrapSchema>, fetcher: typeof fetch = fetch) =>
  send('POST', '/keys/me/wraps', keyStatusSchema, { wrap }, fetcher)

export const removeKeyWrap = (wrapId: string, fetcher: typeof fetch = fetch) =>
  send('DELETE', `/keys/me/wraps/${encodeURIComponent(wrapId)}`, keyStatusSchema, undefined, fetcher)

export const loadPendingGrants = (fetcher: typeof fetch = fetch) =>
  send('GET', '/grants/pending', pendingGrantsSchema, undefined, fetcher)

export const postGrants = (
  grants: { subject: z.infer<typeof subjectSchema>; target: z.infer<typeof targetSchema>; wrapped: string }[],
  fetcher: typeof fetch = fetch,
) => send('POST', '/grants', grantResultSchema, { grants }, fetcher)

export const loadRecovery = (fetcher: typeof fetch = fetch) =>
  send('GET', '/recovery', recoverySchema, undefined, fetcher)

export const setRecoveryHolder = (personId: string, fetcher: typeof fetch = fetch) =>
  send('PUT', '/recovery/holder', recoverySchema, { personId }, fetcher)

export const registerRecoveryKey = (publicKey: string, fetcher: typeof fetch = fetch) =>
  send('PUT', '/recovery/key', recoverySchema, { publicKey }, fetcher)

export const requestRecovery = (
  input: { keyId: string; publicKey: string; wrap: z.infer<typeof keyWrapSchema>; device?: string },
  fetcher: typeof fetch = fetch,
) => send('POST', '/recovery/requests', keyStatusSchema, input, fetcher)

export const cancelRecoveryRequest = (requestId: string, fetcher: typeof fetch = fetch) =>
  send('DELETE', `/recovery/requests/${encodeURIComponent(requestId)}`, keyStatusSchema, undefined, fetcher)

export const declineRecoveryRequest = (requestId: string, fetcher: typeof fetch = fetch) =>
  send('DELETE', `/recovery/requests/${encodeURIComponent(requestId)}`, recoverySchema, undefined, fetcher)

export const loadRecoveryMaterial = (requestId: string, fetcher: typeof fetch = fetch) =>
  send(
    'GET',
    `/recovery/requests/${encodeURIComponent(requestId)}/material`,
    recoveryMaterialSchema,
    undefined,
    fetcher,
  )

export const postRecoveredEnvelopes = (
  requestId: string,
  envelopes: { subject: z.infer<typeof subjectSchema>; wrapped: string }[],
  fetcher: typeof fetch = fetch,
) =>
  send(
    'POST',
    `/recovery/requests/${encodeURIComponent(requestId)}/envelopes`,
    z.object({ created: z.number().int() }),
    { envelopes },
    fetcher,
  )

export const completeRecovery = (requestId: string, fetcher: typeof fetch = fetch) =>
  send(
    'POST',
    `/recovery/requests/${encodeURIComponent(requestId)}/complete`,
    recoverySchema,
    undefined,
    fetcher,
  )

export const loadCases = (fetcher: typeof fetch = fetch) =>
  send('GET', '/cases', caseListSchema, undefined, fetcher)

export const loadCase = (id: string, fetcher: typeof fetch = fetch) =>
  send('GET', `/cases/${encodeURIComponent(id)}`, caseDetailSchema, undefined, fetcher)

export const sendSealedReply = (reportId: string, reply: SealedReply, fetcher: typeof fetch = fetch) =>
  send('POST', `/reports/${encodeURIComponent(reportId)}/messages`, z.unknown(), reply, fetcher)

export const loadChannelKey = (fetcher: typeof fetch = fetch) =>
  send('GET', '/channel-key', channelKeySchema, undefined, fetcher)

export const registerChannelKey = (
  input: {
    keyId: string
    publicKey: string
    ciphertext: string
    envelopes: { holderKind: 'recipient' | 'recovery'; holderId: string; wrapped: string }[]
  },
  fetcher: typeof fetch = fetch,
) => send('PUT', '/channel-key', channelKeySchema, input, fetcher)

export const loadCaseAudio = (caseId: string, fetcher: typeof fetch = fetch) =>
  send('GET', `/cases/${encodeURIComponent(caseId)}/audio`, caseAudioSchema, undefined, fetcher)

export async function loadCaseAudioBytes(caseId: string, fetcher: typeof fetch = fetch): Promise<Uint8Array> {
  const response = await fetcher(`${listeningApi}/cases/${encodeURIComponent(caseId)}/audio/ciphertext`, {
    method: 'GET',
    credentials: 'same-origin',
  })
  if (!response.ok) throw new ListeningRequestError(response.status, null)
  return new Uint8Array(await response.arrayBuffer())
}

export const postAudioEnvelopes = (
  caseId: string,
  envelopes: {
    target: { kind: 'recipient' | 'recovery'; id: string; publicKey: string }
    wrapped: string
  }[],
  fetcher: typeof fetch = fetch,
) =>
  send(
    'POST',
    `/cases/${encodeURIComponent(caseId)}/audio/envelopes`,
    grantResultSchema,
    { envelopes },
    fetcher,
  )
