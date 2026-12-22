import { z } from 'zod'
import { fetchJson, fetchJsonOr } from '../../api/fetch-json.js'
import { learningApi } from './api.js'
import { emailBoardSchema, trackEmailsSchema } from './emails-api.js'

export const emailEventKind = z.enum([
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
export type EmailEventKind = z.infer<typeof emailEventKind>

const numbers = {
  received: z.number().nullable(),
  opened: z.number().nullable(),
  submitted: z.number().nullable(),
  reported: z.number().nullable(),
}

const boardSchema = z.object({
  title: z.string(),
  hasLessons: z.boolean(),
  sending: emailBoardSchema.shape.sending,
  emails: trackEmailsSchema.nullable(),
  settings: z.object({ review: z.boolean(), allPaused: z.boolean() }),
  totals: z.object({
    plain: z.object({ received: z.number(), opened: z.number().nullable() }).nullable(),
    bait: z.object({ received: z.number(), fell: z.number(), reported: z.number() }).nullable(),
    baitFew: z.boolean(),
  }),
  steps: z.array(
    z.object({
      id: z.string(),
      type: z.enum(['plain', 'bait']),
      title: z.string(),
      detail: z.string(),
      timing: z.enum(['first', 'next', 'after_lessons']),
      ready: z.boolean(),
      few: z.boolean(),
      ...numbers,
    }),
  ),
  baits: z.array(
    z.object({
      key: z.string(),
      label: z.string(),
      difficulty: z.number(),
      fromAddress: z.string(),
      ready: z.boolean(),
      few: z.boolean(),
      ...numbers,
    }),
  ),
  upcoming: z.object({
    pending: z.number(),
    groups: z.array(
      z.object({
        id: z.string(),
        type: z.enum(['plain', 'bait']),
        title: z.string(),
        scenario: z.string().nullable(),
        count: z.number(),
        from: z.string(),
        to: z.string(),
        review: z.enum(['pending', 'approved']).nullable(),
        preview: z.object({ from: z.string(), subject: z.string(), text: z.string() }).nullable(),
      }),
    ),
  }),
  history: z.array(
    z.object({
      id: z.string(),
      at: z.string(),
      kind: emailEventKind,
      email: z.string().nullable(),
      actor: z.string().nullable(),
      count: z.number().nullable(),
    }),
  ),
})
export type TrackEmailBoard = z.infer<typeof boardSchema>
export type EmailGroup = TrackEmailBoard['upcoming']['groups'][number]
export type EmailEvent = TrackEmailBoard['history'][number]

const path = (trackId: string) => `${learningApi}/tracks/${encodeURIComponent(trackId)}/emails`

export const loadTrackEmails = (trackId: string) => (signal: AbortSignal) =>
  fetchJsonOr(path(trackId), boardSchema, { signal })

export const changeEmailSettings = (trackId: string, change: { review?: boolean; allPaused?: boolean }) =>
  fetchJson(`${path(trackId)}/settings`, boardSchema, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(change),
  })

export const reviewEmails = (trackId: string, groupId: string, decision: 'approve' | 'reject') =>
  fetchJson(`${path(trackId)}/groups/${encodeURIComponent(groupId)}/${decision}`, boardSchema, {
    method: 'POST',
  })

export const markEmailOpened = (token: string) =>
  fetchJson(`${learningApi}/me/emails/opened`, z.object({ ok: z.boolean() }), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token }),
  })
