import { z } from 'zod'

export const decidedBySchema = z.enum(['person', 'company'])
export type DecidedBy = z.infer<typeof decidedBySchema>

export const reasonNameSchema = z.string().trim().min(2).max(80)

export const exitReasonSchema = z.object({
  id: z.string(),
  decidedBy: decidedBySchema,
  name: z.string(),
  archived: z.boolean(),
})
export type ExitReason = z.infer<typeof exitReasonSchema>

export const newReasonSchema = z.object({ decidedBy: decidedBySchema, name: reasonNameSchema })
export type NewReason = z.infer<typeof newReasonSchema>

export const reasonPatchSchema = z
  .object({ name: reasonNameSchema, archived: z.boolean() })
  .partial()
  .strict()
  .refine((patch) => patch.name !== undefined || patch.archived !== undefined)
export type ReasonPatch = z.infer<typeof reasonPatchSchema>

export const ownAskSchema = z.object({
  lastDay: z.iso.date(),
  reasonId: z.uuid(),
  comment: z
    .string()
    .trim()
    .max(2000)
    .transform((value) => value || null)
    .nullable(),
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
})
export type OwnAskInput = z.infer<typeof ownAskSchema>

export const contactSchema = ownAskSchema.pick({ email: true })

export const registerErrorCodes = [
  'work_email',
  'past_day',
  'unknown_reason',
  'already_asked',
  'handled',
  'closed',
] as const
export type RegisterErrorCode = (typeof registerErrorCodes)[number]

export const ownDoorSchema = z.object({ open: z.boolean(), asked: z.boolean() })
export type OwnDoor = z.infer<typeof ownDoorSchema>

const exitChoicesSchema = z.object({ ownAsks: z.boolean(), leadersReadReason: z.boolean() })
export const exitSettingsSchema = exitChoicesSchema
  .partial()
  .strict()
  .refine((patch) => patch.ownAsks !== undefined || patch.leadersReadReason !== undefined)
export type ExitSettingsPatch = z.infer<typeof exitSettingsSchema>
export const exitSettingsViewSchema = exitChoicesSchema.extend({ canChange: z.boolean() })
export type ExitSettings = z.infer<typeof exitSettingsViewSchema>

export const ownExitSchema = z.object({
  open: z.boolean(),
  today: z.string(),
  suggestedLastDay: z.string(),
  latestLastDay: z.string(),
  reasons: z.array(z.object({ id: z.string(), name: z.string() })),
  email: z.string().nullable(),
  ask: z
    .object({
      askedAt: z.string(),
      lastDay: z.string().nullable(),
      reason: z.string().nullable(),
      comment: z.string().nullable(),
      email: z.string().nullable(),
      state: z.enum(['waiting', 'accepted']),
      canCancel: z.boolean(),
    })
    .nullable(),
})
export type OwnExit = z.infer<typeof ownExitSchema>

export const registeredAskSchema = z.object({
  byName: z.string(),
  own: z.boolean(),
  lastDay: z.string().nullable(),
  reason: z.string().nullable(),
  comment: z.string().nullable(),
  askedAt: z.string(),
  cancelledAt: z.string().nullable(),
})
export type RegisteredAsk = z.infer<typeof registeredAskSchema>

export const registeredContactSchema = z.object({
  email: z.string(),
  source: z.enum(['person', 'people_team', 'admission']),
  confirmedAt: z.string().nullable(),
  confirmedByName: z.string().nullable(),
})
export type RegisteredContact = z.infer<typeof registeredContactSchema>

export type ExitRegistration = { asks: RegisteredAsk[]; contact: RegisteredContact | null }
