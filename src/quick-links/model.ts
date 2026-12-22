import { z } from 'zod'

export const linkPlaces = ['benefits', 'journey'] as const
export const linkContracts = ['clt', 'pj', 'internship'] as const
export type LinkPlace = (typeof linkPlaces)[number]
export type LinkContract = (typeof linkContracts)[number]

export const quickLinkInputSchema = z.object({
  place: z.enum(linkPlaces),
  title: z.string().trim().min(2).max(80),
  note: z.string().trim().max(140),
  url: z.url({ protocol: /^https$/, hostname: z.regexes.domain }).max(1000),
  contracts: z
    .array(z.enum(linkContracts))
    .max(linkContracts.length)
    .transform((chosen) => linkContracts.filter((contract) => chosen.includes(contract))),
})
export type QuickLinkInput = z.infer<typeof quickLinkInputSchema>

export const quickLinkSchema = quickLinkInputSchema.extend({ id: z.string(), updatedAt: z.string() })
export type QuickLink = z.infer<typeof quickLinkSchema>

export const quickLinksSchema = z.object({ links: z.array(quickLinkSchema) })

export const ownLinkSchema = quickLinkSchema.pick({
  id: true,
  place: true,
  title: true,
  note: true,
  url: true,
  contracts: true,
})
export type OwnLink = z.infer<typeof ownLinkSchema>

export const ownLinksSchema = z.object({
  contract: z.enum(linkContracts).nullable(),
  needsContract: z.boolean().default(false),
  links: z.array(ownLinkSchema),
})
export type OwnLinks = z.infer<typeof ownLinksSchema>
