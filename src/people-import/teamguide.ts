import { z } from 'zod'

const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}/)
  .transform((value) => value.slice(0, 10))
const optionalDay = day.nullish().transform((value) => value ?? null)
const optionalText = z
  .string()
  .nullish()
  .transform((value) => value?.trim() || null)
const sourceId = z.number().int()

const personRef = z.object({ id: sourceId, contactEmail: optionalText })

export const teamGuideExportSchema = z.object({
  source: z.literal('teamguide'),
  takenAt: z.iso.datetime(),
  teams: z.array(
    z.object({
      id: sourceId,
      name: z.string().trim().min(1),
      parentId: sourceId.nullable(),
      leader: personRef.nullable(),
    }),
  ),
  roleLevels: z.array(z.object({ id: sourceId, name: z.string().trim().min(1) })),
  resignations: z.array(
    z.object({
      employee: sourceId,
      date: day,
      type: z.string(),
      reasonType: optionalText,
      lastTeam: sourceId.nullish().transform((value) => value ?? null),
    }),
  ),
  employees: z.array(
    z.object({
      id: sourceId,
      name: z.string().trim().min(1),
      socialName: optionalText,
      contactEmail: optionalText,
      telephone: optionalText,
      birthDate: optionalDay,
      address: optionalText,
      admissionDate: optionalDay,
      resignated: z.boolean(),
      workleave: z
        .object({ startDate: optionalDay, endDate: optionalDay })
        .nullish()
        .transform((value) => value ?? null),
      position: z
        .object({ id: sourceId, name: z.string().trim().min(1) })
        .nullish()
        .transform((value) => value ?? null),
      positionHistory: z
        .array(
          z.object({
            position: z.object({ id: sourceId, name: z.string().trim().min(1) }),
            startDate: optionalDay,
          }),
        )
        .default([]),
      roleLevelHistory: z
        .array(z.object({ roleLevel: sourceId, startDate: optionalDay, reason: optionalText }))
        .default([]),
      teams: z.array(z.object({ id: sourceId })).default([]),
      exMembers: z
        .array(z.object({ team: sourceId, memberStartDate: optionalDay, memberEndDate: optionalDay }))
        .default([]),
      leaders: z.array(personRef).default([]),
    }),
  ),
})

export type TeamGuideExport = z.infer<typeof teamGuideExportSchema>
export type TeamGuideEmployee = TeamGuideExport['employees'][number]
export type TeamGuideTeam = TeamGuideExport['teams'][number]
