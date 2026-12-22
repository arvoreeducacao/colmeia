import { runAgentStep } from '../agents/actions.js'
import type { Viewer } from '../core/types.js'
import { FileUnreadable, readIsolated } from '../files/isolated.js'
import type { Stage } from '../flows/types.js'
import {
  AGENT,
  agentReader,
  type LoadedApplication,
  logFailure,
  type RecruitingContext,
  RecruitingError,
} from './context.js'
import { isZip } from './docx.js'
import { InclusionService, protectedTermsIn, screeningTexts } from './inclusion.js'
import type { InsiderRow } from './internal/applicant.js'
import { screeningCorrection, screeningPrompt, screeningSystem } from './prompts.js'
import {
  type Application,
  type ApplicationInput,
  answersOf,
  type CandidateContact,
  type ContactDecision,
  type Opening,
  type ScreeningResult,
  screeningResultSchema,
} from './types.js'

export type ReferralLinks = {
  resolve: (token: string, openingId: string) => Promise<{ id: string; referrerName: string } | null>
  link: (referralId: string, applicationId: string, stage: string) => Promise<void>
}

export type InsiderLinks = {
  find(application: Application): Promise<InsiderRow | null>
  read(row: InsiderRow, opening: Opening, screening: ScreeningResult | null): Promise<unknown>
}

export type ScreeningHooks = {
  referrals?: ReferralLinks
  internal?: InsiderLinks
  onPassed?: (loaded: LoadedApplication) => Promise<void>
  onApplied?: (
    openingId: string,
    applicant: { email: string; name: string; city: string | null; linkedinUrl: string | null },
    applicationId: string,
  ) => Promise<void>
}

async function wordText(bytes: Buffer): Promise<string | null> {
  if (!isZip(bytes)) return null
  return readIsolated('docx', bytes).catch((error: unknown) => {
    if (error instanceof FileUnreadable) return null
    throw error
  })
}

const contactNames: Record<CandidateContact, string> = { name: 'nome', phone: 'telefone' }

const keptContactText = (fields: readonly CandidateContact[]) =>
  `Esta inscrição veio com outro ${fields.map((field) => contactNames[field]).join(' e outro ')}. Como a pessoa já está em um processo, a Colmeia mantém o contato de antes. Confirme com a pessoa pelo contato antigo e decida na página da inscrição.`

const FIRST_RETRY_MS = 45_000
const LONGEST_RETRY_MS = 60 * 60_000

export const retryDelay = (times: number) => Math.min(FIRST_RETRY_MS * 2 ** (times - 1), LONGEST_RETRY_MS)

const decimal = (value: number) => String(value).replace('.', ',')

export class ScreeningService {
  private readonly inclusion: InclusionService
  private readonly failures = new Map<string, { times: number; retryAt: number }>()

  constructor(
    private readonly ctx: RecruitingContext,
    private readonly hooks: ScreeningHooks = {},
  ) {
    this.inclusion = new InclusionService(ctx)
  }

  async apply(slug: string, input: ApplicationInput): Promise<Application> {
    const { store } = this.ctx.deps
    const opening = await store.getOpeningBySlug(slug)
    if (opening?.status !== 'open' || !opening.draft) {
      throw new RecruitingError('not_found', 'opening not found')
    }
    if (input.assessmentAnswer.length > opening.draft.assessment.maxChars) {
      throw new RecruitingError('invalid_input', 'the answer is longer than the limit')
    }
    const fromWord = input.resumeDocx ? await wordText(Buffer.from(input.resumeDocx, 'base64')) : null
    if (input.resumeDocx && !fromWord) {
      throw new RecruitingError('invalid_input', 'the resume is not a readable Word file')
    }
    const resumeText = [input.resumeText, fromWord].filter(Boolean).join('\n\n').slice(0, 20000)
    if (
      input.resumePdf &&
      !Buffer.from(input.resumePdf.slice(0, 8), 'base64').toString('latin1').startsWith('%PDF')
    ) {
      throw new RecruitingError('invalid_input', 'the resume is not a PDF')
    }
    const known = new Map(opening.applicationQuestions.map((question) => [question.id, question]))
    const answers = input.answers.filter((answer) => known.has(answer.questionId))
    const answered = new Set(answers.map((answer) => answer.questionId))
    if (opening.applicationQuestions.some((question) => question.required && !answered.has(question.id))) {
      throw new RecruitingError('invalid_input', 'a required question has no answer')
    }
    for (const answer of answers) {
      const options = known.get(answer.questionId)?.options ?? []
      if (options.length > 0 && !options.includes(answer.answer)) {
        throw new RecruitingError('invalid_input', 'the answer is not one of the options')
      }
    }
    const referral =
      input.referral && this.hooks.referrals
        ? await this.hooks.referrals.resolve(input.referral, opening.id)
        : null
    const contact = { name: input.name, phone: input.phone, city: input.city }
    const candidateId = await store.ensureCandidate({ ...contact, email: input.email })
    const stored = await store.createApplication({
      openingId: opening.id,
      candidateId,
      contact,
      source: referral ? 'referral' : input.source,
      resumeText,
      assessmentAnswer: input.assessmentAnswer,
      resumeFile: input.resumePdf,
      heardFrom: referral ? 'referral' : input.heardFrom,
      referredBy: referral ? referral.referrerName : input.referredBy,
      linkedinUrl: input.linkedinUrl,
      answers: answers.length > 0 ? JSON.stringify(answers) : null,
      stage: (opening.stages[0] as Stage).key,
    })
    if (!stored) throw new RecruitingError('duplicate', 'already applied to this opening')
    const { application, offered } = stored
    if (referral) {
      await this.hooks.referrals
        ?.link(referral.id, application.id, application.stage)
        .catch(logFailure('referral link', application.id))
    }
    await this.ctx.event(
      application.id,
      null,
      'applied',
      `Inscrição com a prova de IA respondida (${input.source})`,
      { source: input.source },
    )
    if (offered.length > 0) {
      await this.ctx.event(application.id, null, 'contact_kept', keptContactText(offered), {
        fields: offered,
      })
    }
    await this.hooks
      .onApplied?.(
        opening.id,
        { email: input.email, name: input.name, city: input.city, linkedinUrl: input.linkedinUrl },
        application.id,
      )
      .catch(logFailure('applied hook', application.id))
    return application
  }

  async settleContactOffer(viewer: Viewer, id: string, input: ContactDecision): Promise<void> {
    this.ctx.requirePeopleTeam(viewer)
    const { application } = await this.ctx.requireApplication(viewer, id)
    const accept = input.decision === 'accept'
    const { name, phone } = input
    if (!(await this.ctx.deps.store.settleOffer(application.id, { name, phone }, accept))) {
      throw new RecruitingError('invalid_state', 'the contact on offer changed')
    }
    const summary = accept
      ? 'Contato novo aceito, depois de confirmar com a pessoa pelo contato antigo'
      : 'Contato novo recusado. O contato antigo continua.'
    await this.ctx.event(
      application.id,
      viewer.personId,
      accept ? 'contact_accepted' : 'contact_refused',
      summary,
    )
  }

  async screenPending(limit = 10): Promise<number> {
    const now = this.ctx.now().getTime()
    const waiting = [...this.failures].filter(([, failure]) => failure.retryAt > now).map(([id]) => id)
    const pending = await this.ctx.deps.store.listUnscreened(limit, waiting)
    let screened = 0
    for (const application of pending) {
      try {
        await this.screen(application.id)
        this.failures.delete(application.id)
        screened++
      } catch (error) {
        const times = (this.failures.get(application.id)?.times ?? 0) + 1
        this.failures.set(application.id, { times, retryAt: now + retryDelay(times) })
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
      'resumeFile',
      'linkedinUrl',
      'answers',
    ])
    if (!content) throw new RecruitingError('not_found', 'application not found')
    const questions = new Map(opening.applicationQuestions.map((question) => [question.id, question.text]))
    const prompt = screeningPrompt({
      draft: opening.draft,
      minScore,
      city: candidate.city,
      resumeText: content.resumeText,
      resumeAttached: content.resumeFile !== null,
      linkedinUrl: content.linkedinUrl,
      questions: answersOf(content.answers).flatMap((answer) => {
        const question = questions.get(answer.questionId)
        return question ? [{ question, answer: answer.answer }] : []
      }),
      answer: content.assessmentAnswer,
      earlierDecisions,
      lessons: await this.ctx.lessons(opening, 'screening'),
      guidance: await this.inclusion.forScreening(opening.id),
    })
    const step = (correction: string | null) =>
      runAgentStep(gateway, actions, {
        agent: AGENT,
        action: 'screening',
        subjectRef: `application:${application.id}`,
        recordedInput: {
          applicationId: application.id,
          openingId: opening.id,
          minScore,
          retried: !!correction,
        },
        call: {
          feature: 'recruiting.screening',
          system: screeningSystem(),
          prompt: correction ? `${prompt}\n\n${correction}` : prompt,
          schema: screeningResultSchema,
          files: content.resumeFile
            ? [{ mediaType: 'application/pdf', data: content.resumeFile }]
            : undefined,
          effort: 'medium',
        },
      })
    let result = await step(null)
    let cited = protectedTermsIn(screeningTexts(result))
    if (cited.length) {
      result = await step(screeningCorrection(cited))
      cited = protectedTermsIn(screeningTexts(result))
    }
    if (cited.length) return this.leaveToPeople(application, result, cited)
    const insider = await this.hooks.internal?.find(application).catch(logFailure('insider', application.id))
    if (insider) return this.holdInsider(application, opening, result, insider)
    const screened = await this.decide(opening, application, result, minScore)
    if (screened.status === 'active' && this.hooks.onPassed) {
      await this.hooks
        .onPassed({ application: screened, opening, candidate })
        .catch(logFailure('first contact', screened.id))
    }
    return (await store.getApplication(screened.id)) as Application
  }

  private async holdInsider(
    application: Application,
    opening: Opening,
    result: ScreeningResult,
    insider: InsiderRow,
  ): Promise<Application> {
    const score = Math.round(result.assessment.score * 10) / 10
    const held = await this.ctx.deps.store.updateApplication(application.id, {
      screenedAt: this.ctx.now().toISOString(),
      score,
      screening: result,
    })
    await this.hooks.internal
      ?.read(insider, opening, result)
      .catch(logFailure('insider reading', application.id))
    await this.ctx.event(
      application.id,
      null,
      'screened',
      'Já trabalha na empresa. A IA leu a jornada da pessoa e o time de Gente decide a triagem.',
      { passed: null, internal: true },
    )
    return held
  }

  private async leaveToPeople(
    application: Application,
    result: ScreeningResult,
    cited: string[],
  ): Promise<Application> {
    const score = Math.round(result.assessment.score * 10) / 10
    await this.ctx.event(
      application.id,
      null,
      'screened',
      'A IA não decidiu esta triagem porque o texto dela citava um atributo protegido. O time de Gente decide.',
      { passed: null, cited },
    )
    return this.ctx.deps.store.updateApplication(application.id, {
      screenedAt: this.ctx.now().toISOString(),
      score,
      screening: result,
    })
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
    const pendingFeedback = await this.ctx.pendingFeedback(opening)
    const rejected = (stage: string, reason: string) => ({
      ...screened,
      status: 'rejected' as const,
      stage,
      rejectedAt: at,
      rejectedStage: stage,
      rejectionReason: reason,
      feedback: result.candidateFeedback,
      ...pendingFeedback,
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
