import { z } from 'zod'

export const evidenceSources = ['zumzum', 'slack', 'github', 'propolis'] as const
export type EvidenceSourceId = (typeof evidenceSources)[number]

export const sourcesSchema = z
  .array(z.enum(evidenceSources))
  .max(evidenceSources.length)
  .transform((list) => evidenceSources.filter((source) => list.includes(source)))

export const companyInputSchema = z.object({ sources: sourcesSchema })
export const teamInputSchema = z.object({ sources: sourcesSchema.nullable() })

export type WorkItem = {
  source: 'github' | 'propolis'
  kind: 'pull_request' | 'review' | 'task' | 'request'
  at: string
  title: string
  place: string
  url: string | null
}

export type SourceChoice = { sources: EvidenceSourceId[]; updatedAt: string; updatedBy: string | null }

export type EvidenceSourcesView = {
  available: Record<EvidenceSourceId, boolean>
  company: { sources: EvidenceSourceId[]; editable: boolean }
  team: { sources: EvidenceSourceId[] | null; editable: true } | null
}
