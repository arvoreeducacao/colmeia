import { Hono } from 'hono'
import { z } from 'zod'
import type { AuthEnv } from '../auth/middleware.js'
import { canReadAssessment } from '../core/policy.js'
import type { CoreStore } from '../core/store.js'
import type { Viewer } from '../core/types.js'
import type { HiringEvidence } from '../recruiting/evidence.js'
import type { FieldVault } from '../security/vault.js'
import type { PerformanceService } from './performance/service.js'
import type { HiringSource, ProbationService } from './probation/service.js'

export type InterviewNote = {
  id: string
  stage: string
  at: string
  met: number
  total: number
  suggestion: 'advance' | 'reject' | 'unsure' | null
  strengths: string[]
  toWatch: string[]
}

export type InterviewSource = (
  viewer: Viewer,
  applicationId: string,
) => Promise<{ openingId: string; interviews: InterviewNote[] } | null>

export type ComparisonDeps = {
  core: Pick<CoreStore, 'getPerson' | 'reportingLines'>
  vault: Pick<FieldVault, 'denied'>
  hiring: HiringSource
  interviews?: InterviewSource
  probation: Pick<ProbationService, 'lastReading'>
  performance: Pick<PerformanceService, 'lastSignedFor'>
}

export type Comparison = {
  hiring:
    | (Pick<HiringEvidence, 'applicationId' | 'openingTitle' | 'screening' | 'trials'> & {
        openingId: string | null
        interviews: InterviewNote[] | null
      })
    | null
  probation: Awaited<ReturnType<ProbationService['lastReading']>>
  performance: Awaited<ReturnType<PerformanceService['lastSignedFor']>>
}

export async function loadComparison(
  deps: ComparisonDeps,
  viewer: Viewer,
  personId: string,
): Promise<Comparison | 'not_found' | 'forbidden'> {
  if (!(await deps.core.getPerson(personId))) return 'not_found'
  if (!canReadAssessment(viewer, personId, await deps.core.reportingLines())) {
    await deps.vault.denied(
      { personId: viewer.personId, purpose: 'hiring_comparison' },
      { subject: { kind: 'person', id: personId }, field: 'probation_reading', tier: 'development' },
    )
    return 'forbidden'
  }
  const applicationId = await deps.hiring.applicationOf(personId)
  const [evidence, followed, probation, performance] = await Promise.all([
    applicationId ? deps.hiring.evidence(applicationId) : undefined,
    applicationId ? deps.interviews?.(viewer, applicationId) : null,
    deps.probation.lastReading(viewer, personId),
    deps.performance.lastSignedFor(viewer, personId),
  ])
  return {
    hiring: evidence
      ? { ...evidence, openingId: followed?.openingId ?? null, interviews: followed?.interviews ?? null }
      : null,
    probation,
    performance,
  }
}

export function createComparisonApi(deps: ComparisonDeps): Hono<AuthEnv> {
  return new Hono<AuthEnv>().get('/:personId', async (c) => {
    const id = z.uuid().safeParse(c.req.param('personId'))
    if (!id.success) return c.json({ error: 'not_found' }, 404)
    const result = await loadComparison(deps, c.get('viewer'), id.data)
    if (result === 'not_found') return c.json({ error: result }, 404)
    if (result === 'forbidden') return c.json({ error: result }, 403)
    return c.json(result)
  })
}
