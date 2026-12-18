import { createHash } from 'node:crypto'
import { z } from 'zod'
import { runAgentStep } from '../../agents/actions.js'
import type { Viewer } from '../../core/types.js'
import { AGENT, logFailure, type RecruitingContext, RecruitingError } from '../context.js'
import {
  assessmentCheckSystem,
  type WritingCase,
  writingCheckPrompt,
  writingGradePrompt,
  writingGradeSystem,
} from '../prompts.js'
import { criterionResultSchema, type Opening } from '../types.js'
import type { WritingAssessmentStore } from './store.js'
import {
  WRITING_PASS_MARK,
  type WritingAssessment,
  type WritingAssessmentInput,
  type WritingCheckReport,
} from './types.js'

const checkOutputSchema = z.object({
  name: z.string().trim().min(1).max(80),
  referenceAnswer: z.string().min(1),
  weakAnswer: z.string().min(1),
})

const gradeSchema = z.object({
  score: z.number().min(0).max(10),
  criteria: z.array(criterionResultSchema).min(1),
})

export type WritingCheckStatus = 'pending' | 'passed' | 'reference_failed' | 'weak_passed'

export const writingCaseHash = (entry: WritingCase): string =>
  createHash('sha256')
    .update(JSON.stringify({ text: entry.case, rubric: entry.rubric, maxChars: entry.maxChars }))
    .digest('hex')

export function writingCheckStatus(entry: WritingAssessment): WritingCheckStatus {
  const report = entry.checkReport
  if (!report || report.caseHash !== writingCaseHash(entry)) return 'pending'
  if (report.referenceScore < WRITING_PASS_MARK) return 'reference_failed'
  if (report.weakScore >= WRITING_PASS_MARK) return 'weak_passed'
  return 'passed'
}

const subjectRef = (id: string) => `writing_assessment:${id}`

export class WritingAssessmentsService {
  private running: Promise<number> | null = null

  constructor(
    private readonly ctx: RecruitingContext,
    private readonly store: WritingAssessmentStore,
  ) {}

  private card(entry: WritingAssessment, usage: { openingId: string; title: string; status: string }[]) {
    return {
      id: entry.id,
      title: entry.title,
      case: entry.case,
      rubric: entry.rubric,
      timeLimitMinutes: entry.timeLimitMinutes,
      maxChars: entry.maxChars,
      status: entry.status,
      check: writingCheckStatus(entry),
      openings: usage
        .filter((use) => use.status !== 'closed')
        .map(({ openingId, title }) => ({ id: openingId, title })),
      updatedAt: entry.updatedAt,
    }
  }

  async list() {
    const [entries, usage] = await Promise.all([this.store.list('active'), this.store.usage()])
    if (entries.some((entry) => writingCheckStatus(entry) === 'pending')) this.checkSoon()
    return { assessments: entries.map((entry) => this.card(entry, usage.get(entry.id) ?? [])) }
  }

  async get(id: string) {
    const entry = await this.store.get(id)
    if (!entry) throw new RecruitingError('not_found', 'assessment not found')
    const usage = await this.store.usage()
    return this.card(entry, usage.get(entry.id) ?? [])
  }

  async create(viewer: Viewer, input: WritingAssessmentInput) {
    this.ctx.requirePeopleTeam(viewer)
    const entry = await this.store.create(input, viewer.personId)
    this.checkSoon()
    return this.card(entry, [])
  }

  async update(viewer: Viewer, id: string, input: WritingAssessmentInput) {
    this.ctx.requirePeopleTeam(viewer)
    const entry = await this.store.update(id, input)
    if (!entry) throw new RecruitingError('not_found', 'assessment not found')
    this.checkSoon()
    const usage = await this.store.usage()
    return this.card(entry, usage.get(entry.id) ?? [])
  }

  async archive(viewer: Viewer, id: string) {
    this.ctx.requirePeopleTeam(viewer)
    const entry = await this.store.get(id)
    if (!entry) throw new RecruitingError('not_found', 'assessment not found')
    if (entry.status !== 'archived') await this.store.setStatus(id, 'archived')
    return { archived: true }
  }

  private async grade(entry: WritingAssessment, answer: string, which: string): Promise<number> {
    const { gateway, actions } = this.ctx.deps
    const result = await runAgentStep(gateway, actions, {
      agent: AGENT,
      action: 'writing_assessment_grade',
      subjectRef: subjectRef(entry.id),
      recordedInput: { assessmentId: entry.id, answer: which },
      recordedOutput: (output) => ({ score: output.score }),
      call: {
        feature: 'recruiting.writing_grade',
        system: writingGradeSystem(),
        prompt: writingGradePrompt(entry, WRITING_PASS_MARK, answer.slice(0, entry.maxChars)),
        schema: gradeSchema,
        effort: 'medium',
      },
    })
    return Math.round(result.score * 10) / 10
  }

  async check(entry: WritingAssessment): Promise<WritingCheckReport> {
    const { gateway, actions } = this.ctx.deps
    const written = await runAgentStep(gateway, actions, {
      agent: AGENT,
      action: 'writing_assessment_check',
      subjectRef: subjectRef(entry.id),
      recordedInput: { assessmentId: entry.id },
      recordedOutput: (output) => ({ name: output.name }),
      call: {
        feature: 'recruiting.writing_check',
        system: assessmentCheckSystem(),
        prompt: writingCheckPrompt(entry),
        schema: checkOutputSchema,
        effort: 'medium',
      },
    })
    const [referenceScore, weakScore] = await Promise.all([
      this.grade(entry, written.referenceAnswer, 'reference'),
      this.grade(entry, written.weakAnswer, 'weak'),
    ])
    const report: WritingCheckReport = {
      caseHash: writingCaseHash(entry),
      referenceScore,
      weakScore,
      checkedAt: this.ctx.now().toISOString(),
    }
    await this.store.setCheckReport(entry.id, report)
    return report
  }

  async checkPending(limit = 3): Promise<number> {
    const pending = (await this.store.list('active')).filter(
      (entry) => writingCheckStatus(entry) === 'pending',
    )
    let checked = 0
    for (const entry of pending.slice(0, limit)) {
      try {
        await this.check(entry)
        checked++
      } catch (error) {
        logFailure('writing assessment check', entry.id)(error)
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

  async settle(): Promise<void> {
    await this.running
  }

  async applyToOpening(opening: Opening, assessmentId: string | null): Promise<void> {
    const { draft } = opening
    if (!draft) throw new RecruitingError('invalid_state', 'the opening has no draft yet')
    if (assessmentId === opening.writingAssessmentId) return
    if (assessmentId === null) {
      const agent = await this.store.agentAssessment(opening.id)
      await this.store.applyToOpening(opening.id, {
        draft: agent ? { ...draft, assessment: agent } : draft,
        writingAssessmentId: null,
        agentAssessment: null,
      })
      return
    }
    const entry = await this.store.get(assessmentId)
    if (entry?.status !== 'active') throw new RecruitingError('not_found', 'assessment not found')
    const agentAssessment = opening.writingAssessmentId
      ? await this.store.agentAssessment(opening.id)
      : draft.assessment
    await this.store.applyToOpening(opening.id, {
      draft: {
        ...draft,
        assessment: {
          case: entry.case,
          rubric: entry.rubric,
          maxChars: entry.maxChars,
          timeLimitMinutes: entry.timeLimitMinutes,
        },
      },
      writingAssessmentId: entry.id,
      agentAssessment,
    })
  }
}
