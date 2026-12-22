import { z } from 'zod'
import {
  criterionSchema,
  evidenceSources,
  answers as standoutAnswers,
} from '../../../../src/standout/model.js'
import { ApiError, fetchJson, fetchJsonOr } from '../../api/fetch-json.js'
import type { Session } from '../../session/session.js'

const base = '/api/standout'
const dev = import.meta.env.DEV

export const readsStandout = (session: Session) => session.roles.includes('people_team')

const settingsSchema = z.object({
  enabled: z.boolean(),
  criteria: z.array(criterionSchema),
  minimum: z.number().int(),
  changedBy: z.string().nullable(),
  changedAt: z.string().nullable(),
})
export type StandoutSettings = z.infer<typeof settingsSchema>
export type StandoutDraft = Pick<StandoutSettings, 'enabled' | 'criteria' | 'minimum'>

const evidenceSchema = z.object({
  source: z.enum(evidenceSources),
  name: z.string().nullable(),
  at: z.string().nullable(),
  to: z.string().nullable(),
})
export type StandoutEvidence = z.infer<typeof evidenceSchema>

export const standoutSchema = z.object({
  enabled: z.boolean(),
  tooFewRecords: z.boolean(),
  signal: z
    .object({
      summary: z.string().nullable(),
      criteria: z.array(
        z.object({
          key: z.string(),
          name: z.string(),
          reason: z.string(),
          evidence: z.array(evidenceSchema),
        }),
      ),
      total: z.number().int(),
      readAt: z.string(),
      unnoticed: z.object({
        samePositionSince: z.string().nullable(),
        leaderSince: z.string().nullable(),
        daysWithoutConversation: z.number().int().nullable(),
      }),
    })
    .nullable(),
  answer: z
    .object({ value: z.enum(standoutAnswers), by: z.string().nullable(), at: z.string().nullable() })
    .nullable(),
})
export type Standout = z.infer<typeof standoutSchema>
export type StandoutSignal = NonNullable<Standout['signal']>
export type AnswerValue = NonNullable<Standout['answer']>['value']

const waitingSchema = z.object({
  people: z.array(
    z.object({
      personId: z.string(),
      name: z.string(),
      positionTitle: z.string().nullable(),
      teamName: z.string().nullable(),
      readAt: z.string(),
    }),
  ),
})
export type WaitingStandout = z.infer<typeof waitingSchema>['people'][number]

const write = (body: unknown): RequestInit => ({
  method: 'PUT',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
})

export const loadStandoutSettings = (signal: AbortSignal): Promise<StandoutSettings> =>
  fetchJsonOr(`${base}/settings`, settingsSchema, {
    signal,
    fallback: dev ? async () => (await import('./example.js')).exampleSettings : undefined,
  })

export const saveStandoutSettings = (draft: StandoutDraft): Promise<StandoutSettings> =>
  fetchJson(`${base}/settings`, settingsSchema, write(draft))

const personPath = (personId: string) => `${base}/people/${encodeURIComponent(personId)}`

export const loadStandout =
  (personId: string, session: Session) =>
  (signal: AbortSignal): Promise<Standout> =>
    fetchJsonOr(personPath(personId), standoutSchema, {
      signal,
      fallback: dev
        ? async () => {
            if (!readsStandout(session) || session.person.id === personId)
              throw new ApiError(403, personPath(personId))
            return (await import('./example.js')).exampleOf(personId)
          }
        : undefined,
    })

export const answerStandout = (personId: string, answer: AnswerValue | null): Promise<Standout> =>
  fetchJson(`${personPath(personId)}/answer`, standoutSchema, write({ answer }))

export const loadWaitingStandouts = async (signal: AbortSignal): Promise<WaitingStandout[]> =>
  (
    await fetchJsonOr(`${base}/waiting`, waitingSchema, {
      signal,
      fallback: dev ? async () => (await import('./example.js')).exampleWaiting : undefined,
    })
  ).people
