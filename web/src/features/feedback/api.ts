import { z } from 'zod'
import { fetchJson, fetchJsonOr } from '../../api/fetch-json.js'

export const feedbackApi = '/api/feedback'

const personSchema = z.object({ id: z.string(), name: z.string() })
export type PersonBrief = z.infer<typeof personSchema>

const statusSchema = z.enum(['pending', 'asked', 'confirming', 'delivered', 'discarded', 'unreachable'])
export type FeedbackStatus = z.infer<typeof statusSchema>

const sbiSchema = z.object({ situation: z.string(), behavior: z.string(), impact: z.string() })
export type Sbi = z.infer<typeof sbiSchema>

export const mineSchema = z.object({
  enabled: z.boolean(),
  leader: personSchema.nullable(),
  people: z.array(personSchema),
  received: z.array(
    z.object({
      id: z.string(),
      giver: personSchema,
      topic: z.string().nullable(),
      deliveredAt: z.string().nullable(),
      sharedWithLeader: z.boolean(),
      sbi: sbiSchema,
    }),
  ),
  requested: z.array(
    z.object({
      id: z.string(),
      giver: personSchema,
      topic: z.string().nullable(),
      status: statusSchema,
      createdAt: z.string(),
    }),
  ),
  given: z.array(
    z.object({
      id: z.string(),
      receiver: personSchema,
      topic: z.string().nullable(),
      status: statusSchema,
      requested: z.boolean(),
      createdAt: z.string(),
      sbi: sbiSchema.nullable(),
    }),
  ),
  team: z.array(
    z.object({
      id: z.string(),
      receiver: personSchema,
      giver: personSchema,
      topic: z.string().nullable(),
      deliveredAt: z.string().nullable(),
      sbi: sbiSchema,
    }),
  ),
})
export type Mine = z.infer<typeof mineSchema>

const dev = import.meta.env.DEV
const example = () => import('./example.js')

export function loadMine(signal: AbortSignal): Promise<Mine> {
  return fetchJsonOr(`${feedbackApi}/mine`, mineSchema, {
    signal,
    fallback: dev ? async () => (await example()).exampleMine() : undefined,
  })
}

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

export const shareFeedback = (id: string, shared: boolean, fetcher: typeof fetch = fetch) =>
  send(`/${id}/share`, 'PUT', { shared }, fetcher)

export const decideFeedback = (
  id: string,
  choice: 'send' | 'discard' | 'restore',
  sbi?: Sbi,
  fetcher: typeof fetch = fetch,
) => send(`/${id}/decide`, 'POST', sbi ? { choice, sbi } : { choice }, fetcher)
