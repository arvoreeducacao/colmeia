import { z } from 'zod'

const calendarDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

export const recordSchema = z.object({
  name: z.string().trim().min(1).max(120),
  preferredName: z.string().trim().min(1).max(60).nullable(),
  teamId: z.uuid().nullable(),
  leaderId: z.uuid().nullable(),
  positionId: z.uuid().nullable(),
  workEmail: z.email().nullable(),
  startDate: calendarDate.nullable(),
  seniorityId: z.uuid().nullable().optional(),
})
export type AdmissionRecord = z.infer<typeof recordSchema>

export const recordPatchSchema = recordSchema.partial().strict()

export const recordGapSchema = z.union([
  z.object({ leaderId: z.uuid() }).strict(),
  z.object({ positionId: z.uuid(), seniorityId: z.uuid().nullable().optional() }).strict(),
])

export const recordOutputSchema = z.object({
  applicationId: z.uuid(),
  record: recordSchema,
  missing: z.array(z.string()),
  personId: z.uuid().nullable(),
  approvedBy: z.uuid().nullable(),
})
export type RecordOutput = z.infer<typeof recordOutputSchema>

export const documentStatuses = ['requested', 'received', 'unchecked', 'refused'] as const
export type DocumentStatus = (typeof documentStatuses)[number]

export const documentStateSchema = z.object({
  status: z.enum(documentStatuses),
  issue: z.string().max(280).nullable(),
  at: z.string().nullable(),
})
export type DocumentState = z.infer<typeof documentStateSchema>

export const documentsOutputSchema = z.object({
  linkVersion: z.number().int().min(1),
  linkIssuedAt: z.string().nullable().optional(),
  sentAt: z.string().nullable(),
  remindedAt: z.string().nullable(),
  answered: z.string().nullable(),
  documents: z.record(z.string(), documentStateSchema),
  cpf: z
    .object({
      number: z.enum(['typed', 'read']).nullable(),
      shownOnId: z.boolean(),
      tail: z
        .string()
        .regex(/^\d{2}$/)
        .optional(),
    })
    .optional(),
  company: z
    .object({
      legalName: z.string(),
      cnpj: z.string(),
      street: z.string(),
      zipCode: z.string(),
      city: z.string(),
      state: z.string(),
    })
    .optional(),
})
export type DocumentsOutput = z.infer<typeof documentsOutputSchema>

export const bookedMeetingSchema = z.object({
  key: z.string(),
  title: z.string(),
  startsAt: z.string(),
  endsAt: z.string(),
  hostId: z.uuid(),
  eventId: z.string(),
  movedFrom: z.string().nullable(),
})
export type BookedMeeting = z.infer<typeof bookedMeetingSchema>

export const meetingsOutputSchema = z.object({ meetings: z.array(bookedMeetingSchema) })

export const accessOutputSchema = z.object({ granted: z.array(z.string()) })

export const satisfied = (state: DocumentState | undefined) =>
  state?.status === 'received' || state?.status === 'unchecked'

export function parseOutput<T>(schema: z.ZodType<T>, value: unknown): T | undefined {
  const parsed = schema.safeParse(value)
  return parsed.success ? parsed.data : undefined
}

export const applicationOf = (subjectRef: string): string | null => {
  const match = /^application:([0-9a-f-]{36})$/.exec(subjectRef)
  return match ? (match[1] as string) : null
}
