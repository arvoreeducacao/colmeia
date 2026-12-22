import { z } from 'zod'
import type { Role } from '../core/types.js'
import { reasonNameSchema } from './register-model.js'

export const RECORD_TALK = 'record_exit_talk'
export const TALK_STEP_NAME = 'Registro da conversa de saída'

export const talkFieldSchema = z.enum(['reason', 'notes'])
export type TalkField = z.infer<typeof talkFieldSchema>

export const talkReaders: readonly Role[] = ['people_team', 'payroll']
export const sharedWithLeaders: readonly TalkField[] = []

export const readsTalks = (roles: readonly Role[]) => roles.some((role) => talkReaders.includes(role))

export const talkInputSchema = z.object({
  happenedOn: z.iso.date(),
  heldBy: z.uuid(),
  reason: reasonNameSchema.nullable(),
  notes: z.string().trim().min(1).max(8000),
})
export type TalkInput = z.infer<typeof talkInputSchema>

export const talkErrorCodes = ['future_day', 'unknown_reason', 'unknown_host', 'not_voluntary'] as const
export type TalkErrorCode = (typeof talkErrorCodes)[number]

const nameSchema = z.object({ id: z.string(), name: z.string() })

export const talkPageSchema = z.object({
  person: nameSchema,
  today: z.string(),
  voluntary: z.boolean(),
  canRecord: z.boolean(),
  canLeaveOut: z.boolean(),
  leadersRead: z.array(talkFieldSchema),
  planned: z.object({ date: z.string(), heldBy: z.string() }).nullable(),
  hosts: z.array(nameSchema),
  reasons: z.array(z.string()),
  asked: z.object({ reason: z.string().nullable(), comment: z.string().nullable() }).nullable(),
  talk: z
    .object({
      happenedOn: z.string(),
      heldBy: nameSchema.nullable(),
      recordedAt: z.string(),
      recordedByName: z.string().nullable(),
      reason: z.string().nullable(),
      notes: z.string().nullable(),
    })
    .nullable(),
})
export type TalkPage = z.infer<typeof talkPageSchema>
