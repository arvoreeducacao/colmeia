import { runAgentStep } from '../agents/actions.js'
import type { Stage } from '../flows/types.js'
import {
  AGENT,
  agentReader,
  type LoadedApplication,
  logFailure,
  type RecruitingContext,
  RecruitingError,
} from './context.js'
import { screeningPrompt, screeningSystem } from './prompts.js'
import {
  type Application,
  type ApplicationInput,
  type Opening,
  type ScreeningResult,
  screeningResultSchema,
} from './types.js'

export type ScreeningHooks = { onPassed?: (loaded: LoadedApplication) => Promise<void> }

const decimal = (value: number) => String(value).replace('.', ',')

export class ScreeningService {
  constructor(
    private readonly ctx: RecruitingContext,
    private readonly hooks: ScreeningHooks = {},
  ) {}

  async apply(slug: string, input: ApplicationInput): Promise<Application> {
    const { store } = this.ctx.deps
    const opening = await store.getOpeningBySlug(slug)
    if (opening?.status !== 'open' || !opening.draft) {
      throw new RecruitingError('not_found', 'opening not found')
    }
    if (input.assessmentAnswer.length > opening.draft.assessment.maxChars) {
      throw new RecruitingError('invalid_input', 'the answer is longer than the limit')
    }
    const candidate = await store.upsertCandidate({
      name: input.name,
      email: input.email,
      phone: input.phone,
      city: input.city,
    })
    const application = await store.createApplication({
      openingId: opening.id,
      candidateId: candidate.id,
      source: input.source,
      resumeText: input.resumeText,
      assessmentAnswer: input.assessmentAnswer,
      stage: (opening.stages[0] as Stage).key,
    })
    if (!application) throw new RecruitingError('duplicate', 'already applied to this opening')
    await this.ctx.event(
      application.id,
      null,
      'applied',
      `Inscrição com a prova de IA respondida (${input.source})`,
      { source: input.source },
    )
    return application
  }

  async screenPending(limit = 10): Promise<number> {
    const pending = await this.ctx.deps.store.listUnscreened(limit)
    let screened = 0
    for (const application of pending) {
      try {
        await this.screen(application.id)
        screened++
      } catch (error) {
        logFailure('screening', application.id)(error)
      }
    }
    return screened
  }

  async screen(applicationId: string): Promise<Application> {
    const { store, gateway, actions } = this.ctx.deps
    const loaded = await this.ctx.loadApplication(applicationId)
    if (!loaded) throw new RecruitingError('not_found', 'application not found')
    const { application, opening, candidate } = loaded
    if (application.screenedAt) return application
    if (!opening.draft) throw new RecruitingError('invalid_state', 'opening without a draft')
    const minScore = opening.stages.find((stage) => stage.key === 'assessment')?.minScore ?? 7
    const earlierDecisions = (await store.rejectionReasons(await this.ctx.chainOf(opening))).map(
      (r) => `${r.byPerson ? 'a person' : 'the agent'} rejected at ${r.stage}: ${r.reason}`,
    )
    const content = await store.readApplicationContent(agentReader('screening'), application.id, [
      'resumeText',
      'assessmentAnswer',
    ])
    if (!content) throw new RecruitingError('not_found', 'application not found')
    const result = await runAgentStep(gateway, actions, {
      agent: AGENT,
      action: 'screening',
      subjectRef: `application:${application.id}`,
      recordedInput: { applicationId: application.id, openingId: opening.id, minScore },
      call: {
        feature: 'recruiting.screening',
        system: screeningSystem(),
        prompt: screeningPrompt({
          draft: opening.draft,
          minScore,
          city: candidate.city,
          resumeText: content.resumeText,
          answer: content.assessmentAnswer,
          earlierDecisions,
          lessons: await this.ctx.lessons(opening, 'screening'),
        }),
        schema: screeningResultSchema,
        effort: 'medium',
      },
    })
    const screened = await this.decide(opening, application, result, minScore)
    if (screened.status === 'active' && this.hooks.onPassed) {
      await this.hooks
        .onPassed({ application: screened, opening, candidate })
        .catch(logFailure('first contact', screened.id))
    }
    return (await store.getApplication(screened.id)) as Application
  }

  private async decide(
    opening: Opening,
    application: Application,
    result: ScreeningResult,
    minScore: number,
  ): Promise<Application> {
    const { store } = this.ctx.deps
    const at = this.ctx.now().toISOString()
    const score = Math.round(result.assessment.score * 10) / 10
    const screened = { screenedAt: at, score, screening: result }
    const rejected = (stage: string, reason: string) => ({
      ...screened,
      status: 'rejected' as const,
      stage,
      rejectedAt: at,
      rejectedStage: stage,
      rejectionReason: reason,
      feedback: result.candidateFeedback,
      feedbackStatus: 'pending' as const,
    })
    if (!result.profile.passed) {
      const reason = result.profile.reasons.join(' ')
      await this.ctx.event(application.id, null, 'screened', `Triagem: não passou. ${reason}`, {
        passed: false,
      })
      return store.updateApplication(application.id, rejected('screening', reason))
    }
    if (score < minScore) {
      const missed = result.assessment.criteria.filter((c) => !c.met).map((c) => c.note)
      const reason = `Nota ${decimal(score)} na prova, abaixo de ${minScore}. ${missed.join(' ')}`.trim()
      await this.ctx.event(application.id, null, 'screened', `Prova de IA: ${reason}`, {
        passed: false,
        score,
      })
      return store.updateApplication(application.id, rejected('assessment', reason))
    }
    const next = this.ctx.stageAfterScreening(opening)
    await this.ctx.event(
      application.id,
      null,
      'screened',
      `Passou na triagem e tirou ${decimal(score)} na prova de IA`,
      { passed: true, score },
    )
    return store.updateApplication(application.id, { ...screened, stage: next.key })
  }
}
