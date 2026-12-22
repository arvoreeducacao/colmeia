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
  existing: z.object({ id, name: z.string(), archived: z.boolean() }),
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
