import { z } from 'zod'
import type { Viewer } from '../core/types.js'
import type { Stage } from '../flows/types.js'
import { type RecruitingContext, RecruitingError } from './context.js'
import type { MessageKind } from './message-approval.js'
import type { RecruitingStore } from './store.js'
import type { Application, ApplicationQuestion, FeedbackChannel, Opening } from './types.js'
import type { RecruitingViews } from './views.js'
import type { WritingAssessmentsService } from './writing/service.js'

const count = z.number().int().nonnegative()

export const setupDraftSchema = z.object({
  rules: z.record(z.string(), z.object({ minScore: z.number().min(0).max(10) })),
  test: z
    .object({
      done: count,
      total: count,
      results: z.array(z.object({ label: z.string(), before: z.string(), after: z.string() })),
      flipped: count,
    })
    .nullable(),
})
export type SetupDraft = z.infer<typeof setupDraftSchema>

type SetupView = Awaited<ReturnType<RecruitingViews['setup']>>

const emptyDraft = (): SetupDraft => ({ rules: {}, test: null })

const decimal = (value: number) => String(value).replace('.', ',')

export const scoreRule = (minScore: number) => `nota ${decimal(minScore)} ou mais`

const passRuleLabel = (stage: Stage) => `${stage.name} · para passar`

export function scoreOptions(current: number): number[] {
  return [...new Set([5, 6, 7, 8, 9, current])].sort((a, b) => a - b)
}

const isScored = (stage: Stage): stage is Stage & { minScore: number } => stage.minScore !== null

export class OpeningSetupService {
  constructor(
    private readonly ctx: RecruitingContext,
    private readonly store: RecruitingStore,
    private readonly views: RecruitingViews,
    private readonly writing: WritingAssessmentsService | null = null,
  ) {}

  private async draftOf(openingId: string): Promise<SetupDraft> {
    const raw = await this.store.getSetupDraft(openingId)
    const parsed = setupDraftSchema.safeParse(raw)
    return parsed.success ? parsed.data : emptyDraft()
  }

  private changedStages(opening: Opening, draft: SetupDraft) {
    return opening.stages.flatMap((stage) => {
      const rule = draft.rules[stage.key]
      if (!rule || !isScored(stage) || rule.minScore === stage.minScore) return []
      return [{ stage, before: stage.minScore, after: rule.minScore }]
    })
  }

  private async editable(viewer: Viewer, openingId: string): Promise<Opening> {
    const opening = await this.ctx.requireOpening(viewer, openingId)
    await this.ctx.requireAct(viewer, opening, 'leader')
    if (opening.status === 'closed') throw new RecruitingError('invalid_state', 'the opening is closed')
    return opening
  }

  async view(viewer: Viewer, openingId: string): Promise<SetupView> {
    const [base, opening] = await Promise.all([
      this.views.setup(viewer, openingId),
      this.ctx.requireOpening(viewer, openingId),
    ])
    const draft = await this.draftOf(openingId)
    const changed = this.changedStages(opening, draft)
    const byKey = new Map(opening.stages.map((stage) => [stage.key, stage]))
    return {
      ...base,
      draftChanges: changed.length > 0 ? changed.length : null,
      stages: base.stages.map((row) => {
        const stage = byKey.get(row.id)
        if (!stage || !isScored(stage)) return row
        const current = draft.rules[stage.key]?.minScore ?? stage.minScore
        const published = stage.passRule ?? scoreRule(stage.minScore)
        return {
          ...row,
          passRule: {
            current: current === stage.minScore ? published : scoreRule(current),
            options: scoreOptions(stage.minScore).map((score) =>
              score === stage.minScore ? published : scoreRule(score),
            ),
          },
        }
      }),
      test: changed.length > 0 ? draft.test : null,
      changes: changed.map(({ stage, before, after }) => ({
        label: passRuleLabel(stage),
        before: stage.passRule ?? scoreRule(before),
        after: scoreRule(after),
      })),
    }
  }

  async setPassRule(viewer: Viewer, openingId: string, stageKey: string, rule: string): Promise<SetupView> {
    const opening = await this.editable(viewer, openingId)
    const stage = opening.stages.find((s) => s.key === stageKey)
    if (!stage) throw new RecruitingError('not_found', 'the opening has no such stage')
    const published = stage.passRule ?? (isScored(stage) ? scoreRule(stage.minScore) : null)
    const chosen = isScored(stage)
      ? scoreOptions(stage.minScore).find((score) =>
          score === stage.minScore ? rule === published : rule === scoreRule(score),
        )
      : undefined
    if (chosen === undefined) {
      const current = (await this.view(viewer, openingId)).stages.find((s) => s.id === stageKey)
      if (current?.passRule.current === rule) return this.view(viewer, openingId)
      throw new RecruitingError('unprocessable', 'the rule is not one of the options of this stage')
    }
    const draft = await this.draftOf(openingId)
    const rules = { ...draft.rules }
    if (isScored(stage) && chosen === stage.minScore) delete rules[stage.key]
    else rules[stage.key] = { minScore: chosen }
    const sameRules = JSON.stringify(rules) === JSON.stringify(draft.rules)
    const next = { rules, test: sameRules ? draft.test : null }
    await this.store.setSetupDraft(openingId, Object.keys(rules).length > 0 ? next : null)
    return this.view(viewer, openingId)
  }

  async setFeedbackChannel(viewer: Viewer, openingId: string, channel: FeedbackChannel): Promise<SetupView> {
    const opening = await this.editable(viewer, openingId)
    if (opening.feedbackChannel !== channel) await this.store.setFeedbackChannel(openingId, channel)
    return this.view(viewer, openingId)
  }

  async setQuestions(
    viewer: Viewer,
    openingId: string,
    questions: ApplicationQuestion[],
  ): Promise<SetupView> {
    this.ctx.requirePeopleTeam(viewer)
    await this.editable(viewer, openingId)
    await this.store.setApplicationQuestions(openingId, questions)
    return this.view(viewer, openingId)
  }

  async setMessageApproval(
    viewer: Viewer,
    openingId: string,
    kind: MessageKind,
    required: boolean | null,
  ): Promise<SetupView> {
    const opening = await this.editable(viewer, openingId)
    if (kind !== 'outreach') this.ctx.requirePeopleTeam(viewer)
    const { [kind]: _, ...others } = opening.messageApproval
    await this.store.setMessageApproval(
      openingId,
      required === null ? others : { ...others, [kind]: required },
    )
    return this.view(viewer, openingId)
  }

  async setWritingAssessment(
    viewer: Viewer,
    openingId: string,
    assessmentId: string | null,
  ): Promise<SetupView> {
    const opening = await this.editable(viewer, openingId)
    if (!this.writing) throw new RecruitingError('invalid_state', 'the assessment library is not available')
    await this.writing.applyToOpening(opening, assessmentId)
    return this.view(viewer, openingId)
  }

  async setListed(viewer: Viewer, openingId: string, listed: boolean): Promise<SetupView> {
    this.ctx.requirePeopleTeam(viewer)
    const opening = await this.editable(viewer, openingId)
    if (opening.listed !== listed) await this.store.setListed(openingId, listed)
    return this.view(viewer, openingId)
  }

  private async scoreAt(stage: Stage, application: Application): Promise<number | null> {
    if (!stage.trial) {
      if (application.screening?.profile.passed !== true) return null
      return application.score
    }
    const trial = await this.store.getTrial(application.id, stage.key)
    return trial?.status === 'done' ? trial.score : null
  }

  async test(viewer: Viewer, openingId: string, sample: number): Promise<SetupView> {
    const opening = await this.editable(viewer, openingId)
    const draft = await this.draftOf(openingId)
    const changed = this.changedStages(opening, draft)
    if (changed.length === 0) throw new RecruitingError('invalid_state', 'there is no draft to test')
    const recent = (await this.store.listApplications({ openingId }))
      .filter((application) => application.screenedAt !== null)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .slice(0, sample)
    const flips = new Set<string>()
    const results = []
    for (const { stage, before, after } of changed) {
      let passedBefore = 0
      let passedAfter = 0
      for (const application of recent) {
        const score = await this.scoreAt(stage, application)
        if (score === null) continue
        const was = score >= before
        const would = score >= after
        if (was) passedBefore++
        if (would) passedAfter++
        if (was !== would) flips.add(application.id)
      }
      results.push({
        label: `${stage.name} · passariam`,
        before: String(passedBefore),
        after: String(passedAfter),
      })
    }
    await this.store.setSetupDraft(openingId, {
      ...draft,
      test: { done: recent.length, total: recent.length, results, flipped: flips.size },
    })
    return this.view(viewer, openingId)
  }

  async publish(viewer: Viewer, openingId: string): Promise<SetupView> {
    const opening = await this.editable(viewer, openingId)
    const draft = await this.draftOf(openingId)
    const changed = this.changedStages(opening, draft)
    if (changed.length === 0) throw new RecruitingError('invalid_state', 'there is no draft to publish')
    const after = new Map(changed.map((change) => [change.stage.key, change.after]))
    const stages = opening.stages.map((stage) => {
      const minScore = after.get(stage.key)
      return minScore === undefined ? stage : { ...stage, minScore, passRule: scoreRule(minScore) }
    })
    await this.store.publishSetup(openingId, stages)
    return this.view(viewer, openingId)
  }
}
