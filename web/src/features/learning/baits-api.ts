import { z } from 'zod'
import { fetchJson, fetchJsonOr } from '../../api/fetch-json.js'
import { learningApi } from './api.js'
import { emailBoardSchema } from './emails-api.js'

export const baitEventKind = z.enum([
  'started',
  'paused',
  'resumed',
  'finished',
  'all_paused',
  'all_resumed',
  'review_on',
  'review_off',
  'scheduled',
  'held',
  'skipped',
  'sent',
  'failed',
  'approved',
  'rejected',
])
export type BaitEventKind = z.infer<typeof baitEventKind>

const boardSchema = z.object({
  sending: emailBoardSchema.shape.sending,
  settings: z.object({ paused: z.boolean(), review: z.boolean() }),
  people: z.object({ received: z.number(), fell: z.number(), reported: z.number() }).nullable(),
  baits: z.array(
    z.object({
      key: z.string(),
      label: z.string(),
      difficulty: z.number(),
      fromAddress: z.string(),
      ready: z.boolean(),
      received: z.number().nullable(),
      opened: z.number().nullable(),
      submitted: z.number().nullable(),
      reported: z.number().nullable(),
    }),
  ),
  upcoming: z.object({
    total: z.number(),
    pending: z.number(),
    sends: z.array(
      z.object({
        id: z.string(),
        scenario: z.string(),
        track: z.string(),
        scheduledFor: z.string(),
        review: z.enum(['pending', 'approved']).nullable(),
      }),
    ),
  }),
  history: z.array(
    z.object({
      id: z.string(),
      at: z.string(),
      kind: baitEventKind,
      track: z.string().nullable(),
      scenario: z.string().nullable(),
      actor: z.string().nullable(),
      count: z.number().nullable(),
    }),
  ),
})
export type BaitsBoard = z.infer<typeof boardSchema>
export type BaitEvent = BaitsBoard['history'][number]

const contentSchema = z.object({
  id: z.string(),
  title: z.string(),
  lessons: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      unit: z.string(),
      questions: z.array(
        z.object({
          id: z.string(),
          kind: z.enum(['judge', 'spot', 'choice', 'chat', 'challenge']),
          prompt: z.string(),
        }),
      ),
    }),
  ),
})
export type TrackContent = z.infer<typeof contentSchema>

export const loadBaits = (signal: AbortSignal) => fetchJsonOr(`${learningApi}/baits`, boardSchema, { signal })

export const changeBaits = (change: Partial<BaitsBoard['settings']>) =>
  fetchJson(`${learningApi}/baits/settings`, boardSchema, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(change),
  })

export const reviewBait = (sendId: string, decision: 'approve' | 'reject') =>
  fetchJson(`${learningApi}/baits/sends/${encodeURIComponent(sendId)}/${decision}`, boardSchema, {
    method: 'POST',
  })

export const loadTrackContent = (trackId: string) => (signal: AbortSignal) =>
  fetchJsonOr(`${learningApi}/tracks/${encodeURIComponent(trackId)}/content`, contentSchema, { signal })
