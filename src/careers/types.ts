import { z } from 'zod'

export const workplaceModes = ['remote', 'hybrid', 'onsite'] as const
export const workplaceModeSchema = z.enum(workplaceModes)
export type WorkplaceMode = z.infer<typeof workplaceModeSchema>

export const contractTypes = ['clt', 'pj', 'internship', 'temporary'] as const
export const contractTypeSchema = z.enum(contractTypes)
export type ContractType = z.infer<typeof contractTypeSchema>

const slugSchema = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)

export const workplaceSchema = z.object({
  mode: workplaceModeSchema,
  city: z.string().min(1).nullable(),
})
export type Workplace = z.infer<typeof workplaceSchema>

export const paySchema = z
  .object({
    currency: z.literal('BRL'),
    min: z.number().int().positive(),
    max: z.number().int().positive().nullable(),
    commission: z.boolean(),
  })
  .refine((pay) => pay.max === null || pay.max >= pay.min, { message: 'max must not be below min' })
export type Pay = z.infer<typeof paySchema>

export const publishedOpeningSchema = z.object({
  slug: slugSchema,
  title: z.string().min(1),
  team: z.string().min(1),
  teamSize: z.number().int().positive().nullable(),
  workplace: workplaceSchema,
  pay: paySchema.nullable(),
  contract: contractTypeSchema.nullable(),
  summary: z.string().min(1),
  responsibilities: z.array(z.string().min(1)),
  requirements: z.array(z.string().min(1)),
  publishedAt: z.iso.datetime(),
})
export type PublishedOpening = z.infer<typeof publishedOpeningSchema>

export const openingCardSchema = publishedOpeningSchema.pick({
  slug: true,
  title: true,
  team: true,
  teamSize: true,
  workplace: true,
  pay: true,
})
export type OpeningCard = z.infer<typeof openingCardSchema>

export const employerRatingSchema = z.object({
  source: z.string().min(1),
  rating: z.number().min(0).max(5),
  reviewCount: z.number().int().nonnegative(),
  quote: z
    .object({
      text: z.string().min(1).max(280),
      role: z.string().min(1),
      month: z.string().regex(/^\d{4}-\d{2}$/),
    })
    .nullable(),
})
export type EmployerRating = z.infer<typeof employerRatingSchema>

export const benefitKinds = [
  'meal',
  'health',
  'dental',
  'childcare',
  'fitness',
  'education',
  'remote',
  'other',
] as const
export const benefitSchema = z.object({
  kind: z.enum(benefitKinds),
  label: z.string().min(1),
})
export type Benefit = z.infer<typeof benefitSchema>

export const careersContentSchema = z.object({
  companyName: z.string().min(1),
  headline: z.string().min(1),
  subheadline: z.string().min(1).nullable(),
  responseDays: z.number().int().positive().nullable(),
  benefits: z.array(benefitSchema),
  employerRating: employerRatingSchema.nullable(),
  contactUrl: z.url().nullable(),
  talentPoolUrl: z.url().nullable(),
})
export type CareersContent = z.infer<typeof careersContentSchema>

export const careersPageSchema = z.object({
  content: careersContentSchema,
  openings: z.array(openingCardSchema),
})
export type CareersPage = z.infer<typeof careersPageSchema>
