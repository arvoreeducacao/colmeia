import { z } from 'zod'

const id = z.uuid()

export const titleSchema = z.string().trim().min(2).max(120)
export const seniorityNameSchema = z.string().trim().min(2).max(40)

export const positionEntrySchema = z.object({
  id,
  title: z.string(),
  level: z.string().nullable(),
  people: z.number().int().nonnegative(),
  systems: z.number().int().nonnegative(),
  tracks: z.number().int().nonnegative(),
  archived: z.boolean(),
})
export type PositionEntry = z.infer<typeof positionEntrySchema>

export const seniorityEntrySchema = z.object({
  id,
  name: z.string(),
  people: z.number().int().nonnegative(),
  archived: z.boolean(),
})
export type SeniorityEntry = z.infer<typeof seniorityEntrySchema>

export const catalogSchema = z.object({
  positions: z.array(positionEntrySchema),
  seniorities: z.array(seniorityEntrySchema),
})
export type Catalog = z.infer<typeof catalogSchema>

export const catalogOptionsSchema = z.object({
  positions: z.array(z.object({ id, title: z.string(), archived: z.boolean() })),
  seniorities: z.array(z.object({ id, name: z.string(), archived: z.boolean() })),
})
export type CatalogOptions = z.infer<typeof catalogOptionsSchema>

export const createdSchema = z.object({ id })

export const duplicateSchema = z.object({
  error: z.literal('duplicate_name'),
  existing: z.object({
    id,
    name: z.string(),
    archived: z.boolean(),
    mergedInto: z.string().nullish(),
  }),
})
export type Duplicate = z.infer<typeof duplicateSchema>

export const correctionInputSchema = z.object({
  positionId: id.nullable(),
  seniorityId: id.nullable(),
  accepted: z.string().max(100).optional(),
})
export type CorrectionInput = z.infer<typeof correctionInputSchema>

const accessItemSchema = z.object({ systemId: z.string(), name: z.string(), scope: z.string().nullable() })
export type AccessItem = z.infer<typeof accessItemSchema>
const trackItemSchema = z.object({ id: z.string(), title: z.string() })
export type TrackItem = z.infer<typeof trackItemSchema>

export const effectsSchema = z.object({
  access: z.object({ added: z.array(accessItemSchema), removed: z.array(accessItemSchema) }),
  tracks: z.object({ added: z.array(trackItemSchema), removed: z.array(trackItemSchema) }),
})
export type Effects = z.infer<typeof effectsSchema>

export const correctionReviewSchema = z.object({
  error: z.literal('needs_review'),
  key: z.string(),
  effects: effectsSchema,
})
export type CorrectionReview = z.infer<typeof correctionReviewSchema>

export const placementSchema = z.object({ positionId: id.nullable(), seniorityId: id.nullable() })
export type Placement = z.infer<typeof placementSchema>

export const titledSchema = z.object({ positionId: id, seniorityId: id.nullable() })

const systemsLineSchema = z.object({ people: z.number().int().positive(), names: z.array(z.string()) })
export type EffectLine = z.infer<typeof systemsLineSchema>

export const outcomeSchema = z.object({
  gains: z.array(systemsLineSchema),
  losses: z.array(systemsLineSchema),
})
export type Outcome = z.infer<typeof outcomeSchema>

export const everyPackage = 'all'
export const sameAccess = 'none'

export const mergeMemberSchema = z.object({
  id,
  title: z.string(),
  level: z.string().nullable(),
  archived: z.boolean(),
  systems: z.array(z.string()),
  seniorityId: id.nullable(),
  people: z.array(z.object({ id, name: z.string(), seniority: z.string().nullable() })),
  left: z.number().int().nonnegative(),
})
export type MergeMember = z.infer<typeof mergeMemberSchema>

export const mergePreviewSchema = z.object({
  key: z.string(),
  members: z.array(mergeMemberSchema),
  packages: z.array(
    z.object({
      from: z.union([id, z.literal(everyPackage), z.literal(sameAccess)]),
      systems: z.array(z.string()),
      outcome: outcomeSchema,
    }),
  ),
  tracks: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      positionIds: z.array(id),
      starts: z.number().int().nonnegative(),
      stops: z.number().int().nonnegative(),
    }),
  ),
  requests: z.number().int().nonnegative(),
})
export type MergePreview = z.infer<typeof mergePreviewSchema>

export const mergeInputSchema = z.object({
  key: z.string().max(100),
  positionId: id,
  title: titleSchema,
  members: z.array(titledSchema).min(1).max(50),
  packageFrom: z.union([id, z.literal(everyPackage), z.literal(sameAccess)]).nullable(),
  tracks: z.array(z.object({ id: z.string().max(200), keep: z.boolean() })).max(200),
})
export type MergeInput = z.infer<typeof mergeInputSchema>

export const cleanupGroupSchema = z.object({
  key: z.string(),
  positionId: id,
  title: z.string(),
  members: z.array(
    z.object({
      id,
      title: z.string(),
      level: z.string().nullable(),
      marked: z.boolean(),
      seniorityId: id.nullable(),
      people: z.number().int().nonnegative(),
      receiving: z.number().int().nonnegative(),
    }),
  ),
  choice: z.enum(['seniority', 'package', 'tracks']).nullable(),
})
export type CleanupGroup = z.infer<typeof cleanupGroupSchema>

export const mergeRecordSchema = z.object({
  id,
  title: z.string(),
  members: z.array(z.object({ title: z.string(), level: z.string().nullable() })),
  people: z.number().int().nonnegative(),
  by: z.string().nullable(),
  at: z.string(),
  undone: z.object({ by: z.string().nullable(), at: z.string() }).nullable(),
  covered: z.boolean(),
})
export type MergeRecord = z.infer<typeof mergeRecordSchema>

export const undoPreviewSchema = z.object({
  key: z.string(),
  returning: z.array(z.object({ id, name: z.string() })),
  staying: z.number().int().nonnegative(),
  separated: z.number().int().nonnegative(),
  access: outcomeSchema,
  tracks: outcomeSchema,
  keepsPackage: z.boolean(),
})
export type UndoPreview = z.infer<typeof undoPreviewSchema>
