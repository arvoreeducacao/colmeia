import { z } from 'zod'
import { ApiError, fetchJsonOr } from '../../api/fetch-json.js'
import type { Session } from '../../session/session.js'
import { hiringSchema, periodStatuses, readingSchema } from '../reviews/probation-api.js'

const levelSchema = z.enum(['below', 'meets', 'above']).nullable()

export const comparisonSchema = z.object({
  hiring: hiringSchema
    .extend({
      openingId: z.string().nullable(),
      interviews: z
        .array(
          z.object({
            id: z.string(),
            stage: z.string(),
            at: z.string(),
            met: z.number().int(),
            total: z.number().int(),
            suggestion: z.enum(['advance', 'reject', 'unsure']).nullable(),
            strengths: z.array(z.string()),
            toWatch: z.array(z.string()),
          }),
        )
        .nullable(),
    })
    .nullable(),
  probation: z
    .object({
      id: z.string(),
      status: z.enum(periodStatuses),
      startDate: z.string(),
      reading: readingSchema.nullable(),
      day: z.number().int().nullable(),
      readAt: z.string().nullable(),
      decision: z.enum(['continue', 'end']).nullable(),
    })
    .nullable(),
  performance: z
    .object({
      cycle: z.string(),
      cycleId: z.string(),
      signedAt: z.string().nullable(),
      performance: levelSchema,
      culture: levelSchema,
      strongest: z.string(),
      toDevelop: z.string(),
    })
    .nullable(),
})
export type Comparison = z.infer<typeof comparisonSchema>

const comparisonPath = (personId: string) => `/api/reviews/comparison/${encodeURIComponent(personId)}`

function example(personId: string, session: Session) {
  return async (): Promise<Comparison> => {
    const [{ canReadAssessment }, { exampleOrg }, { reportingLines }, { comparisonExample }] =
      await Promise.all([
        import('../../../../src/core/policy.js'),
        import('../../../../src/org/fixtures.js'),
        import('../../../../src/profile/source.js'),
        import('./comparison-example.js'),
      ])
    const viewer = { personId: session.person.id, roles: session.roles }
    if (!canReadAssessment(viewer, personId, reportingLines(exampleOrg.people)))
      throw new ApiError(403, comparisonPath(personId))
    return comparisonExample
  }
}

export const loadComparison = (personId: string, session: Session) => (signal: AbortSignal) =>
  fetchJsonOr(comparisonPath(personId), comparisonSchema, {
    signal,
    fallback: import.meta.env.DEV ? example(personId, session) : undefined,
  })
