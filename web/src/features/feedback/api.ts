import { z } from 'zod'
import { fetchJson, fetchJsonOr } from '../../api/fetch-json.js'

export const feedbackApi = '/api/feedback'

const personSchema = z.object({ id: z.string(), name: z.string() })
export type PersonBrief = z.infer<typeof personSchema>

const sbiSchema = z.object({ situation: z.string(), behavior: z.string(), impact: z.string() })
export type Sbi = z.infer<typeof sbiSchema>

const itemSchema = z.object({
  id: z.string(),
  source: z.enum(['heard', 'written']),
  giver: personSchema,
  receiver: personSchema,
  leader: personSchema.nullable(),
  at: z.string(),
  where: z.enum(['one_on_one', 'meeting', 'chat', 'written']),
  topic: z.string().nullable(),
  conversationId: z.string().nullable(),
  text: z.string().nullable(),
  sbi: sbiSchema.nullable(),
  suggestion: z.string().nullable(),
})
export type FeedbackItem = z.infer<typeof itemSchema>

const openSchema = z.object({
  id: z.string(),
  giver: personSchema,
  receiver: personSchema,
  topic: z.string().nullable(),
  status: z.enum(['pending', 'asked', 'unreachable']),
})
export type OpenItem = z.infer<typeof openSchema>

export const mineSchema = z.object({
  enabled: z.boolean(),
  leads: z.boolean(),
  people: z.array(personSchema),
  waiting: z.array(itemSchema),
  received: z.array(itemSchema),
  given: z.array(itemSchema),
  team: z.array(itemSchema),
  open: z.array(openSchema),
})
export type Mine = z.infer<typeof mineSchema>

export const receivedBySchema = z.object({
  items: z.array(itemSchema),
  recent: z.object({ count: z.number().int(), days: z.number().int() }).nullable(),
})
export type ReceivedBy = z.infer<typeof receivedBySchema>

const waitingSchema = z.object({ count: z.number() })

const dev = import.meta.env.DEV
const example = () => import('./example.js')

export function loadMine(signal: AbortSignal): Promise<Mine> {
  return fetchJsonOr(`${feedbackApi}/mine`, mineSchema, {
    signal,
    fallback: dev ? async () => (await example()).exampleMine() : undefined,
  })
}

export function loadWaiting(signal: AbortSignal): Promise<{ count: number }> {
  return fetchJsonOr(`${feedbackApi}/waiting`, waitingSchema, {
    signal,
    fallback: dev ? async () => ({ count: (await example()).exampleMine().waiting.length }) : undefined,
  })
}

export const loadReceivedBy =
  (personId: string) =>
  (signal: AbortSignal): Promise<ReceivedBy> =>
    fetchJsonOr(`${feedbackApi}/people/${encodeURIComponent(personId)}`, receivedBySchema, {
      signal,
      fallback: dev ? () => ({ items: [], recent: null }) : undefined,
    })

const send = (path: string, method: string, body: unknown, fetcher: typeof fetch) =>
  fetchJson(
    `${feedbackApi}${path}`,
    mineSchema,
    { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) },
    fetcher,
  )

export const askFeedback = (giverId: string, topic: string, fetcher: typeof fetch = fetch) =>
  send('/ask', 'POST', { giverId, topic: topic || null }, fetcher)

export const offerFeedback = (receiverId: string, topic: string, fetcher: typeof fetch = fetch) =>
  send('/offer', 'POST', { receiverId, topic: topic || null }, fetcher)

export type Choice = 'confirm' | 'refuse' | 'restore'
export type Edit = { text: string } | { sbi: Sbi }

const writtenChoice = { confirm: 'send', refuse: 'discard', restore: 'restore' } as const

export const decide = (
  item: Pick<FeedbackItem, 'id' | 'source'>,
  choice: Choice,
  edit?: Edit,
  fetcher: typeof fetch = fetch,
) =>
  item.source === 'heard'
    ? send(`/heard/${item.id}/decide`, 'POST', { choice, ...edit }, fetcher)
    : send(`/${item.id}/decide`, 'POST', { choice: writtenChoice[choice], ...edit }, fetcher)
