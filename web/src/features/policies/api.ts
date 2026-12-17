import { z } from 'zod'
import {
  type Answer,
  answerSchema,
  type Board,
  boardSchema,
  type Notice,
  noticeSchema,
  type PolicySummary,
  policySummarySchema,
  type ReadablePolicy,
  readablePolicySchema,
  versionSchema,
} from '../../../../src/policies/model.js'
import { fetchJsonOr } from '../../api/fetch-json.js'
import type { Session } from '../../session/session.js'

export type {
  Answer,
  Audience,
  Board,
  Citation,
  Notice,
  PolicySummary,
  PolicyVersion,
  ReadablePolicy,
  Suggestion,
} from '../../../../src/policies/model.js'

export const policiesPath = '/api/policies'

const dev = import.meta.env.DEV

const example = () => import('./example.js')

export const managesPolicies = (session: Session) =>
  session.roles.some((role) => role === 'people_team' || role === 'admin')

export const loadPolicyBoard = (signal: AbortSignal): Promise<Board> =>
  fetchJsonOr(policiesPath, boardSchema, {
    signal,
    fallback: dev ? async () => (await example()).exampleBoard() : undefined,
  })

const readableSchema = z.object({ policies: z.array(readablePolicySchema) })

export const loadReadable = async (signal: AbortSignal): Promise<ReadablePolicy[]> =>
  (
    await fetchJsonOr(`${policiesPath}/readable`, readableSchema, {
      signal,
      fallback: dev ? async () => ({ policies: (await example()).exampleReadable() }) : undefined,
    })
  ).policies

const editableSchema = z.object({ summary: policySummarySchema, version: versionSchema })
export type Editable = z.infer<typeof editableSchema>

export const loadPolicy = (id: string) => (signal: AbortSignal) =>
  fetchJsonOr(`${policiesPath}/${encodeURIComponent(id)}`, editableSchema, {
    signal,
    fallback: dev ? async () => (await example()).examplePolicy(id) : undefined,
  })

export class PoliciesRequestError extends Error {
  constructor(readonly status: number) {
    super(`policies request failed with ${status}`)
  }
}

async function send<Schema extends z.ZodType>(
  path: string,
  method: 'POST' | 'PUT',
  body: unknown,
  schema: Schema,
  devFallback: () => Promise<z.infer<Schema>>,
  fetcher: typeof fetch = fetch,
): Promise<z.infer<Schema>> {
  const response = await fetcher(`${policiesPath}${path}`, {
    method,
    credentials: 'same-origin',
    headers: { accept: 'application/json', 'content-type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  })
  if (!response.ok) {
    if (dev && (response.status === 404 || response.status >= 500)) return devFallback()
    throw new PoliciesRequestError(response.status)
  }
  return schema.parse(z.unknown().parse(await response.json()))
}

export const askPolicies = (question: string, fetcher?: typeof fetch): Promise<Answer> =>
  send(
    '/ask',
    'POST',
    { question },
    answerSchema,
    async () => (await example()).exampleAnswer(question),
    fetcher,
  )

export type PolicyDraft = { title: string; audience: 'everyone' | 'leaders'; body: string }

export const createPolicy = (draft: PolicyDraft): Promise<PolicySummary> =>
  send('', 'POST', draft, policySummarySchema, async () => (await example()).exampleCreate(draft))

export const savePolicyDraft = (id: string, draft: PolicyDraft): Promise<PolicySummary> =>
  send(`/${encodeURIComponent(id)}/draft`, 'PUT', draft, policySummarySchema, async () =>
    (await example()).exampleSave(id, draft),
  )

const publishedSchema = z.object({ summary: policySummarySchema, notice: noticeSchema.nullable() })

export const publishPolicy = (id: string) =>
  send(`/${encodeURIComponent(id)}/publish`, 'POST', {}, publishedSchema, async () =>
    (await example()).examplePublish(id),
  )

export type SuggestionMove = 'draft' | 'dismiss' | 'undo'

const movedSchema = z.union([policySummarySchema, z.object({ ok: z.literal(true) })])

export const moveSuggestion = (topic: string, move: SuggestionMove) =>
  send(`/suggestions/${move}`, 'POST', { topic }, movedSchema, async () =>
    (await example()).exampleSuggestionMove(topic, move),
  )

export type NoticeMove = 'approve' | 'dismiss' | 'undo'

export const moveNotice = (id: string, move: NoticeMove, message?: string): Promise<Notice> =>
  send(
    `/notices/${encodeURIComponent(id)}/${move}`,
    'POST',
    move === 'approve' && message !== undefined ? { message } : {},
    noticeSchema,
    async () => (await example()).exampleNoticeMove(id, move, message),
  )
