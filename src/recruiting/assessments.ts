import { createHash } from 'node:crypto'
import { z } from 'zod'
import { runAgentStep } from '../agents/actions.js'
import type { Viewer } from '../core/types.js'
import { AGENT, logFailure, type RecruitingContext } from './context.js'
import { assessmentCheckPrompt, assessmentCheckSystem, screeningPrompt, screeningSystem } from './prompts.js'
import type { Opening, OpeningDraft } from './types.js'
import { screeningResultSchema } from './types.js'
import { decisionId } from './views.js'
import { writingCheckStatus } from './writing/service.js'
import type { WritingAssessmentStore } from './writing/store.js'

const checkOutputSchema = z.object({
  name: z.string().trim().min(1).max(80),
  referenceAnswer: z.string().min(1),
  weakAnswer: z.string().min(1),
})

export const assessmentCheckSchema = z.object({
  name: z.string().min(1),
  caseHash: z.string().min(1),
  referenceScore: z.number().min(0).max(10),
  weakScore: z.number().min(0).max(10),
  checkedAt: z.string().min(1),
})
export type AssessmentCheck = z.infer<typeof assessmentCheckSchema>

export type CheckStatus = 'passed' | 'reference_failed' | 'weak_passed'

const DAY = 24 * 60 * 60 * 1000
const CHECK_RESUME = 'Not part of this check: grade only the assessment answer.'

export function caseHash(draft: OpeningDraft): string {
  const { case: text, rubric, maxChars } = draft.assessment
  return createHash('sha256').update(JSON.stringify({ text, rubric, maxChars })).digest('hex')
}

export const passMarkOf = (opening: Opening): number =>
  opening.stages.find((stage) => stage.key === 'assessment')?.minScore ?? 7

export function checkStatus(check: AssessmentCheck, passMark: number): CheckStatus {
  if (check.referenceScore < passMark) return 'reference_failed'
  if (check.weakScore >= passMark) return 'weak_passed'
  return 'passed'
}

const parseCheck = (raw: unknown) => {
  const parsed = assessmentCheckSchema.safeParse(raw)
  return parsed.success ? parsed.data : null
}

export class AssessmentsService {
  private running: Promise<number> | null = null

  constructor(
    private readonly ctx: RecruitingContext,
    private readonly writing: WritingAssessmentStore | null = null,
  ) {}

  private async grade(opening: Opening, draft: OpeningDraft, answer: string, which: string) {
    const { gateway, actions } = this.ctx.deps
    const result = await runAgentStep(gateway, actions, {
      agent: AGENT,
      action: 'assessment_check_grade',
      subjectRef: `opening:${opening.id}`,
      recordedInput: { openingId: opening.id, answer: which },
      recordedOutput: (output) => ({ score: output.assessment.score }),
      call: {
        feature: 'recruiting.screening',
        system: screeningSystem(),
        prompt: screeningPrompt({
          draft,
          minScore: passMarkOf(opening),
          city: null,
          resumeText: CHECK_RESUME,
          answer,
          earlierDecisions: [],
          lessons: [],
        }),
        schema: screeningResultSchema,
        effort: 'medium',
      },
    })
    return Math.round(result.assessment.score * 10) / 10
  }

  async check(opening: Opening): Promise<AssessmentCheck | null> {
    const { draft } = opening
    if (!draft) return null
    const { gateway, actions, store } = this.ctx.deps
    const written = await runAgentStep(gateway, actions, {
      agent: AGENT,
      action: 'assessment_check',
      subjectRef: `opening:${opening.id}`,
      recordedInput: { openingId: opening.id },
      recordedOutput: (output) => ({ name: output.name }),
      call: {
        feature: 'recruiting.assessment_check',
        system: assessmentCheckSystem(),
        prompt: assessmentCheckPrompt(draft),
        schema: checkOutputSchema,
        effort: 'medium',
      },
    })
    const clip = (text: string) => text.slice(0, draft.assessment.maxChars)
    const [referenceScore, weakScore] = await Promise.all([
      this.grade(opening, draft, clip(written.referenceAnswer), 'reference'),
      this.grade(opening, draft, clip(written.weakAnswer), 'weak'),
    ])
    const check: AssessmentCheck = {
      name: written.name,
      caseHash: caseHash(draft),
      referenceScore,
      weakScore,
      checkedAt: this.ctx.now().toISOString(),
    }
    await store.setAssessmentCheck(opening.id, check)
    return check
  }

  private async stale(): Promise<Opening[]> {
    const { store } = this.ctx.deps
    const open = (await store.listOpenings({ status: 'open' })).filter(
      (opening) => opening.draft && !opening.writingAssessmentId,
    )
    const checks = await store.assessmentChecks(open.map((opening) => opening.id))
    return open.filter((opening) => {
      const check = parseCheck(checks.get(opening.id))
      return !check || check.caseHash !== caseHash(opening.draft as OpeningDraft)
    })
  }

  async checkPending(limit = 3): Promise<number> {
    let checked = 0
    for (const opening of (await this.stale()).slice(0, limit)) {
      try {
        if (await this.check(opening)) checked++
      } catch (error) {
        logFailure('assessment check', opening.id)(error)
      }
    }
    return checked
  }

  checkSoon(): void {
    if (this.running) return
    this.running = this.checkPending().finally(() => {
      this.running = null
    })
  }

  async list(viewer: Viewer) {
    const { store } = this.ctx.deps
    const visible = (await this.ctx.visibleOpenings(viewer, 'open')).filter((opening) => opening.draft)
    const openings = visible.filter((opening) => !opening.writingAssessmentId)
    const ids = openings.map((opening) => opening.id)
    const [checks, stats] = await Promise.all([
      store.assessmentChecks(ids),
      store.assessmentStats(ids, new Date(this.ctx.now().getTime() - 30 * DAY)),
    ])
    let missing = false
    const assessments = openings.flatMap((opening) => {
      const draft = opening.draft as OpeningDraft
      const check = parseCheck(checks.get(opening.id))
      if (!check || check.caseHash !== caseHash(draft)) {
        missing = true
        return []
      }
      const stat = stats.get(opening.id)
      return [
        {
          id: decisionId(`assessment:${opening.id}`),
          name: check.name,
          kind: 'ai_writing' as const,
          size: { unit: 'minutes' as const, value: draft.assessment.timeLimitMinutes },
          openings: [opening.title],
          takenLast30Days: stat?.taken ?? 0,
          averageScore: stat?.averageScore ?? null,
          aiCostCents: null,
          check: checkStatus(check, passMarkOf(opening)),
        },
      ]
    })
    if (missing) this.checkSoon()
    return { assessments: [...(await this.library(visible)), ...assessments] }
  }

  private async library(openings: Opening[]) {
    const writing = this.writing
    if (!writing) return []
    const groups = new Map<string, Opening[]>()
    for (const opening of openings) {
      if (!opening.writingAssessmentId) continue
      groups.set(opening.writingAssessmentId, [...(groups.get(opening.writingAssessmentId) ?? []), opening])
    }
    const since = new Date(this.ctx.now().getTime() - 30 * DAY)
    const rows = await Promise.all(
      [...groups].map(async ([entryId, using]) => {
        const entry = await writing.get(entryId)
        if (!entry) return null
        const stat = await writing.stats(
          using.map((opening) => opening.id),
          since,
        )
        const check = writingCheckStatus(entry)
        return {
          id: decisionId(`writing:${entry.id}`),
          name: entry.title,
          kind: 'library_writing' as const,
          size: { unit: 'minutes' as const, value: entry.timeLimitMinutes },
          openings: using.map((opening) => opening.title),
          takenLast30Days: stat.taken,
          averageScore: stat.averageScore,
          aiCostCents: null,
          check: check === 'pending' ? null : check,
        }
      }),
    )
    return rows.flatMap((row) => (row ? [row] : []))
  }
}
