import { z } from 'zod'
import { type AgentActionLog, runAgentStep } from '../agents/actions.js'
import type { ModelGateway } from '../agents/gateway.js'
import type { CoreStore } from '../core/store.js'
import type { Viewer } from '../core/types.js'
import { canAct, canFollow, type FlowSubject, isPeopleTeam } from '../flows/policy.js'
import { recruitingTemplate } from '../flows/recruiting.js'
import type { FlowStore } from '../flows/store.js'
import type { Stage, StepOwner } from '../flows/types.js'
import type { Calendar, CandidateMessenger } from './ports.js'
import {
  draftPrompt,
  draftSystem,
  intakePrompt,
  intakeSystem,
  messagePrompt,
  messageSystem,
  screeningPrompt,
  screeningSystem,
} from './prompts.js'
import { freeSlots, type WorkingHours } from './slots.js'
import type { RecruitingStore } from './store.js'
import {
  type Application,
  type ApplicationInput,
  type Candidate,
  type IntakeAnswer,
  intakeQuestionSchema,
  type Interview,
  type Opening,
  type OpeningDraft,
  openingDraftSchema,
  type ScreeningResult,
  screeningResultSchema,
} from './types.js'

export class RecruitingError extends Error {
  constructor(
    readonly code: 'not_found' | 'forbidden' | 'invalid_state' | 'invalid_input' | 'duplicate' | 'no_slot',
    message: string,
  ) {
    super(message)
    this.name = 'RecruitingError'
  }
}

export type RecruitingDeps = {
  core: CoreStore
  store: RecruitingStore
  flows: FlowStore
  gateway: ModelGateway
  actions: AgentActionLog
  messenger: CandidateMessenger
  calendar: Calendar
  now?: () => Date
  workingHours?: WorkingHours
}

const AGENT = 'recruiting'
const FLOW = recruitingTemplate.key

const intakeOutputSchema = z.object({
  title: z.string().min(1),
  teamName: z.string().min(1).nullable(),
  previousOpeningId: z.string().nullable(),
  questions: z.array(intakeQuestionSchema).max(3),
})

const conversationOutputSchema = z.object({
  reply: z.string().min(1),
  decision: z.enum(['continue', 'advance', 'reject']),
  reason: z.string().min(1),
})

const feedbackOutputSchema = z.object({ feedback: z.string().min(1) })

const interviewMinutes: Record<string, number> = { people_interview: 60, leader_interview: 45 }

export function slugify(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

const tokens = (text: string) =>
  new Set(
    slugify(text)
      .split('-')
      .filter((word) => word.length > 2),
  )

function similarity(a: string, b: string): number {
  const left = tokens(a)
  const right = tokens(b)
  let shared = 0
  for (const word of left) if (right.has(word)) shared++
  return shared / Math.max(1, Math.min(left.size, right.size))
}

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name

const formatLocal = (iso: string, hours: WorkingHours) => {
  const local = new Date(Date.parse(iso) + hours.utcOffsetMinutes * 60_000)
  const day = String(local.getUTCDate()).padStart(2, '0')
  const month = String(local.getUTCMonth() + 1).padStart(2, '0')
  const hour = String(local.getUTCHours()).padStart(2, '0')
  const minute = String(local.getUTCMinutes()).padStart(2, '0')
  return `${day}/${month} às ${hour}h${minute === '00' ? '' : minute}`
}

export class RecruitingService {
  private readonly now: () => Date
  private readonly hours: WorkingHours

  constructor(private readonly deps: RecruitingDeps) {
    this.now = deps.now ?? (() => new Date())
    this.hours = deps.workingHours ?? { utcOffsetMinutes: -180, startHour: 9, endHour: 18 }
  }

  template() {
    return recruitingTemplate
  }

  async subjectOf(opening: Opening, viewer: Viewer): Promise<FlowSubject & { requestedBy: string }> {
    return {
      leaderId: opening.hiringManagerId,
      isLeaderAbove: await this.deps.core.isLeaderOf(viewer.personId, opening.hiringManagerId),
      requestedBy: opening.requestedBy,
    }
  }

  async canSee(viewer: Viewer, opening: Opening): Promise<boolean> {
    return canFollow(viewer, await this.subjectOf(opening, viewer))
  }

  async requireOpening(viewer: Viewer, id: string): Promise<Opening> {
    const opening = await this.deps.store.getOpening(id)
    if (!opening || !(await this.canSee(viewer, opening)))
      throw new RecruitingError('not_found', 'opening not found')
    return opening
  }

  async visibleOpenings(viewer: Viewer, status?: Opening['status']): Promise<Opening[]> {
    const openings = await this.deps.store.listOpenings({ status })
    if (isPeopleTeam(viewer)) return openings
    const visible: Opening[] = []
    for (const opening of openings) if (await this.canSee(viewer, opening)) visible.push(opening)
    return visible
  }

  private async requireAct(viewer: Viewer, opening: Opening, owner: StepOwner) {
    if (!canAct(viewer, owner, await this.subjectOf(opening, viewer))) {
      throw new RecruitingError('forbidden', 'this step belongs to someone else')
    }
  }

  private requirePeopleTeam(viewer: Viewer) {
    if (!isPeopleTeam(viewer)) throw new RecruitingError('forbidden', 'only the people team decides this')
  }

  private async chainOf(opening: Opening): Promise<string[]> {
    const ids = [opening.id]
    let previous = opening.previousOpeningId
    while (previous && !ids.includes(previous) && ids.length < 10) {
      ids.push(previous)
      previous = (await this.deps.store.getOpening(previous))?.previousOpeningId ?? null
    }
    return ids
  }

  private async lessons(opening: Opening, step: string): Promise<string[]> {
    const chain = await this.chainOf(opening)
    const lessons = await this.deps.flows.listLessons({
      flow: FLOW,
      step,
      scopeRefs: [...chain.map((id) => `opening:${id}`), 'flow:recruiting'],
    })
    return lessons.map((lesson) => lesson.lesson)
  }

  async requestOpening(
    viewer: Viewer,
    input: { text: string; hiringManagerId?: string; teamId?: string | null },
  ): Promise<Opening> {
    const managerId = input.hiringManagerId ?? viewer.personId
    const manager = await this.deps.core.getPerson(managerId)
    if (!manager || manager.status === 'offboarded')
      throw new RecruitingError('invalid_input', 'unknown hiring manager')
    if (!isPeopleTeam(viewer)) {
      const leadsSomeone = (await this.deps.core.directReports(viewer.personId)).length > 0
      const allowed =
        managerId === viewer.personId
          ? leadsSomeone
          : await this.deps.core.isLeaderOf(viewer.personId, managerId)
      if (!allowed)
        throw new RecruitingError('forbidden', 'only leaders and the people team ask for openings')
    }
    const requester = await this.deps.core.getPerson(viewer.personId)
    const earlier = (await this.deps.store.listOpenings()).filter((o) => o.draft !== null).slice(0, 30)
    const intake = await runAgentStep(this.deps.gateway, this.deps.actions, {
      agent: AGENT,
      action: 'opening_intake',
      subjectRef: `person:${viewer.personId}`,
      recordedInput: { requestText: input.text, earlierOpeningIds: earlier.map((o) => o.id) },
      call: {
        feature: 'recruiting.opening_intake',
        system: intakeSystem(),
        prompt: intakePrompt({
          requestText: input.text,
          requesterName: requester?.preferredName ?? requester?.name ?? 'a leader',
          teamName: null,
          earlierOpenings: earlier.map((o) => ({
            id: o.id,
            title: o.title,
            teamName: o.teamName,
            status: o.status,
          })),
        }),
        schema: intakeOutputSchema,
        effort: 'low',
      },
    })
    const previous = earlier.find((o) => o.id === intake.previousOpeningId) ?? null
    const created = await this.deps.store.createOpening({
      title: intake.title,
      teamId: input.teamId ?? manager.teamId,
      teamName: intake.teamName ?? previous?.teamName ?? null,
      hiringManagerId: managerId,
      requestedBy: viewer.personId,
      previousOpeningId: previous?.id ?? null,
      requestText: input.text,
      stages: recruitingTemplate.stages,
      flowTemplate: recruitingTemplate.key,
      flowVersion: recruitingTemplate.version,
    })
    const opening = await this.deps.store.updateOpening(created.id, {
      intake: { questions: intake.questions, answers: [] },
    })
    if (intake.questions.length > 0) return opening
    return this.draft(opening, null)
  }

  async answerIntake(viewer: Viewer, id: string, answers: IntakeAnswer[]): Promise<Opening> {
    const opening = await this.requireOpening(viewer, id)
    if (opening.status !== 'intake')
      throw new RecruitingError('invalid_state', 'the opening is not waiting for answers')
    if (
      viewer.personId !== opening.requestedBy &&
      viewer.personId !== opening.hiringManagerId &&
      !isPeopleTeam(viewer)
    ) {
      throw new RecruitingError('forbidden', 'only who asked for the opening answers')
    }
    const known = new Set(opening.intake.questions.map((q) => q.id))
    if (answers.some((a) => !known.has(a.questionId)))
      throw new RecruitingError('invalid_input', 'unknown question')
    const updated = await this.deps.store.updateOpening(id, { intake: { ...opening.intake, answers } })
    return this.draft(updated, null)
  }

  private async draft(opening: Opening, changeRequest: string | null): Promise<Opening> {
    const previous = opening.previousOpeningId
      ? await this.deps.store.getOpening(opening.previousOpeningId)
      : undefined
    const pastDescriptions = (await this.deps.store.listPastDescriptions())
      .map((description) => ({ description, score: similarity(description.title, opening.title) }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)
      .map((entry) => entry.description)
    const teamSize = opening.teamId
      ? (await this.deps.core.listPeople({ teamId: opening.teamId, status: 'active' })).length
      : null
    const questions = new Map(opening.intake.questions.map((q) => [q.id, q.question]))
    const draft = await runAgentStep(this.deps.gateway, this.deps.actions, {
      agent: AGENT,
      action: 'opening_draft',
      subjectRef: `opening:${opening.id}`,
      recordedInput: {
        openingId: opening.id,
        pastDescriptionIds: pastDescriptions.map((d) => d.id),
        previousOpeningId: previous?.id ?? null,
        changeRequest,
      },
      call: {
        feature: 'recruiting.opening_draft',
        system: draftSystem(opening.stages),
        prompt: draftPrompt({
          opening,
          answers: opening.intake.answers.map((a) => ({
            question: questions.get(a.questionId) ?? a.questionId,
            answer: a.answer,
          })),
          previousDraft: previous?.draft ?? null,
          pastDescriptions,
          teamSize,
          lessons: await this.lessons(opening, 'opening_draft'),
          changeRequest,
        }),
        schema: openingDraftSchema,
        effort: 'medium',
      },
    })
    return this.deps.store.updateOpening(opening.id, {
      draft,
      title: draft.title,
      teamName: draft.teamName ?? opening.teamName,
      headcount: draft.headcount,
      status: 'awaiting_approval',
    })
  }

  async editDraft(viewer: Viewer, id: string, changes: Partial<OpeningDraft>): Promise<Opening> {
    this.requirePeopleTeam(viewer)
    const opening = await this.requireOpening(viewer, id)
    if (!opening.draft || !['awaiting_approval', 'changes_requested'].includes(opening.status)) {
      throw new RecruitingError('invalid_state', 'only a draft waiting for approval can change')
    }
    const parsed = openingDraftSchema.safeParse({ ...opening.draft, ...changes })
    if (!parsed.success) throw new RecruitingError('invalid_input', 'the draft does not match the schema')
    return this.deps.store.updateOpening(id, {
      draft: parsed.data,
      title: parsed.data.title,
      teamName: parsed.data.teamName,
      headcount: parsed.data.headcount,
    })
  }

  async decideOpening(
    viewer: Viewer,
    id: string,
    input: { decision: 'approve' | 'request_changes'; reason?: string | null },
  ): Promise<Opening> {
    this.requirePeopleTeam(viewer)
    const opening = await this.requireOpening(viewer, id)
    if (!['awaiting_approval', 'changes_requested'].includes(opening.status) || !opening.draft) {
      throw new RecruitingError('invalid_state', 'the opening is not waiting for approval')
    }
    const subjectRef = `opening:${id}`
    if (input.decision === 'approve') {
      await this.deps.flows.recordApproval({
        flow: FLOW,
        point: 'open_opening',
        subjectRef,
        decision: 'approved',
        reason: input.reason ?? null,
        decidedBy: viewer.personId,
      })
      return this.deps.store.updateOpening(id, {
        status: 'open',
        slug: await this.uniqueSlug(opening.draft.title),
        peoplePartnerId: viewer.personId,
        publishedAt: this.now().toISOString(),
      })
    }
    const reason = input.reason?.trim()
    if (!reason) throw new RecruitingError('invalid_input', 'say what to change')
    await this.deps.flows.recordApproval({
      flow: FLOW,
      point: 'open_opening',
      subjectRef,
      decision: 'rejected',
      reason,
      decidedBy: viewer.personId,
    })
    await this.deps.flows.addLesson({
      flow: FLOW,
      step: 'opening_draft',
      scopeRef: subjectRef,
      kind: 'correction',
      lesson: reason,
      authorId: viewer.personId,
    })
    const waiting = await this.deps.store.updateOpening(id, { status: 'changes_requested' })
    return this.draft(waiting, reason)
  }

  private async uniqueSlug(title: string): Promise<string> {
    const base = slugify(title) || 'vaga'
    let slug = base
    for (let n = 2; await this.deps.store.slugTaken(slug); n++) slug = `${base}-${n}`
    return slug
  }

  async closeOpening(viewer: Viewer, id: string): Promise<Opening> {
    this.requirePeopleTeam(viewer)
    const opening = await this.requireOpening(viewer, id)
    if (opening.status === 'closed') return opening
    return this.deps.store.updateOpening(id, { status: 'closed', closedAt: this.now().toISOString() })
  }

  async teach(viewer: Viewer, id: string, step: 'screening' | 'conversation', lesson: string): Promise<void> {
    const opening = await this.requireOpening(viewer, id)
    await this.requireAct(viewer, opening, 'leader')
    await this.deps.flows.addLesson({
      flow: FLOW,
      step,
      scopeRef: `opening:${id}`,
      kind: 'instruction',
      lesson,
      authorId: viewer.personId,
    })
  }

  async apply(slug: string, input: ApplicationInput): Promise<Application> {
    const opening = await this.deps.store.getOpeningBySlug(slug)
    if (opening?.status !== 'open' || !opening.draft) {
      throw new RecruitingError('not_found', 'opening not found')
    }
    if (input.assessmentAnswer.length > opening.draft.assessment.maxChars) {
      throw new RecruitingError('invalid_input', 'the answer is longer than the limit')
    }
    const candidate = await this.deps.store.upsertCandidate({
      name: input.name,
      email: input.email,
      phone: input.phone,
      city: input.city,
    })
    const first = opening.stages[0] as Stage
    const application = await this.deps.store.createApplication({
      openingId: opening.id,
      candidateId: candidate.id,
      source: input.source,
      resumeText: input.resumeText,
      assessmentAnswer: input.assessmentAnswer,
      stage: first.key,
    })
    if (!application) throw new RecruitingError('duplicate', 'already applied to this opening')
    await this.deps.store.addEvent({
      applicationId: application.id,
      type: 'applied',
      actorId: null,
      summary: `Inscrição com a prova de IA respondida (${input.source})`,
      data: { source: input.source },
    })
    return application
  }

  async screenPending(limit = 10): Promise<number> {
    const pending = await this.deps.store.listUnscreened(limit)
    let screened = 0
    for (const application of pending) {
      try {
        await this.screen(application.id)
        screened++
      } catch (error) {
        console.error(
          `screening failed for application ${application.id}`,
          error instanceof Error ? error.message : error,
        )
      }
    }
    return screened
  }

  async screen(applicationId: string): Promise<Application> {
    const application = await this.deps.store.getApplication(applicationId)
    if (!application) throw new RecruitingError('not_found', 'application not found')
    if (application.screenedAt) return application
    const opening = await this.deps.store.getOpening(application.openingId)
    const candidate = await this.deps.store.getCandidate(application.candidateId)
    if (!opening?.draft || !candidate) throw new RecruitingError('invalid_state', 'opening without a draft')
    const assessmentStage = opening.stages.find((stage) => stage.key === 'assessment')
    const minScore = assessmentStage?.minScore ?? 7
    const chain = await this.chainOf(opening)
    const earlierDecisions = (await this.deps.store.rejectionReasons(chain)).map(
      (r) => `${r.byPerson ? 'a person' : 'the agent'} rejected at ${r.stage}: ${r.reason}`,
    )
    const result = await runAgentStep(this.deps.gateway, this.deps.actions, {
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
          resumeText: application.resumeText,
          answer: application.assessmentAnswer,
          earlierDecisions,
          lessons: await this.lessons(opening, 'screening'),
        }),
        schema: screeningResultSchema,
        effort: 'medium',
      },
    })
    const screened = await this.applyScreening(opening, application, result, minScore)
    if (screened.status === 'active' && this.stageOf(opening, screened.stage).owner === 'agent') {
      await this.converse(
        opening,
        screened,
        candidate,
        'The candidate passed the screening. Start the conversation for this stage.',
      ).catch((error) =>
        console.error(
          `first contact failed for application ${screened.id}`,
          error instanceof Error ? error.message : error,
        ),
      )
    }
    return (await this.deps.store.getApplication(screened.id)) as Application
  }

  private async applyScreening(
    opening: Opening,
    application: Application,
    result: ScreeningResult,
    minScore: number,
  ): Promise<Application> {
    const at = this.now().toISOString()
    const score = Math.round(result.assessment.score * 10) / 10
    const base = { screenedAt: at, score, screening: result }
    const assessmentIndex = opening.stages.findIndex((stage) => stage.key === 'assessment')
    const next = opening.stages[assessmentIndex + 1] ?? opening.stages[opening.stages.length - 1]
    if (!result.profile.passed) {
      const reason = result.profile.reasons.join(' ')
      await this.event(application.id, null, 'screened', `Triagem: não passou. ${reason}`, { passed: false })
      return this.deps.store.updateApplication(application.id, {
        ...base,
        status: 'rejected',
        rejectedAt: at,
        rejectedStage: 'screening',
        rejectionReason: reason,
        feedback: result.candidateFeedback,
        feedbackStatus: 'pending',
      })
    }
    if (score < minScore) {
      const missed = result.assessment.criteria.filter((c) => !c.met).map((c) => c.note)
      const reason =
        `Nota ${String(score).replace('.', ',')} na prova, abaixo de ${minScore}. ${missed.join(' ')}`.trim()
      await this.event(application.id, null, 'screened', `Prova de IA: ${reason}`, { passed: false, score })
      return this.deps.store.updateApplication(application.id, {
        ...base,
        status: 'rejected',
        stage: 'assessment',
        rejectedAt: at,
        rejectedStage: 'assessment',
        rejectionReason: reason,
        feedback: result.candidateFeedback,
        feedbackStatus: 'pending',
      })
    }
    await this.event(
      application.id,
      null,
      'screened',
      `Passou na triagem e tirou ${String(score).replace('.', ',')} na prova de IA`,
      { passed: true, score },
    )
    return this.deps.store.updateApplication(application.id, {
      ...base,
      stage: next?.key ?? application.stage,
    })
  }

  private event(applicationId: string, actorId: string | null, type: string, summary: string, data = {}) {
    return this.deps.store.addEvent({ applicationId, actorId, type, summary: summary.slice(0, 280), data })
  }

  async requireApplication(
    viewer: Viewer,
    id: string,
  ): Promise<{ application: Application; opening: Opening; candidate: Candidate }> {
    const application = await this.deps.store.getApplication(id)
    if (!application) throw new RecruitingError('not_found', 'application not found')
    const opening = await this.requireOpening(viewer, application.openingId).catch(() => {
      throw new RecruitingError('not_found', 'application not found')
    })
    const candidate = (await this.deps.store.getCandidate(application.candidateId)) as Candidate
    return { application, opening, candidate }
  }

  private stageOf(opening: Opening, key: string): Stage {
    const stage = opening.stages.find((s) => s.key === key)
    if (!stage) throw new RecruitingError('invalid_input', `unknown stage ${key}`)
    return stage
  }

  private ownerToAct(stage: Stage): StepOwner {
    return stage.owner === 'agent' ? 'people_team' : stage.owner
  }

  async move(viewer: Viewer, id: string, toStage: string, note?: string | null): Promise<Application> {
    const { application, opening } = await this.requireApplication(viewer, id)
    if (application.status !== 'active')
      throw new RecruitingError('invalid_state', 'the application is not active')
    const from = this.stageOf(opening, application.stage)
    const to = this.stageOf(opening, toStage)
    await this.requireAct(viewer, opening, this.ownerToAct(from))
    if (to.key === 'offer') this.requirePeopleTeam(viewer)
    const who = await this.nameOf(viewer.personId)
    await this.event(
      id,
      viewer.personId,
      'moved',
      `${who} moveu de ${from.name} para ${to.name}${note ? `: ${note}` : ''}`,
      {
        from: from.key,
        to: to.key,
      },
    )
    return this.deps.store.updateApplication(id, { stage: to.key })
  }

  async reject(
    viewer: Viewer,
    id: string,
    input: { reason: string; feedback?: string | null },
  ): Promise<Application> {
    const { application, opening, candidate } = await this.requireApplication(viewer, id)
    if (application.status !== 'active')
      throw new RecruitingError('invalid_state', 'the application is not active')
    const stage = this.stageOf(opening, application.stage)
    await this.requireAct(viewer, opening, this.ownerToAct(stage))
    const feedback =
      input.feedback?.trim() || (await this.writeFeedback(opening, application, candidate, input.reason))
    const who = await this.nameOf(viewer.personId)
    await this.event(id, viewer.personId, 'rejected', `${who} reprovou em ${stage.name}: ${input.reason}`, {
      stage: stage.key,
    })
    return this.deps.store.updateApplication(id, {
      status: 'rejected',
      rejectedAt: this.now().toISOString(),
      rejectedStage: stage.key,
      rejectionReason: input.reason,
      rejectedBy: viewer.personId,
      feedback,
      feedbackStatus: 'pending',
    })
  }

  private async writeFeedback(
    opening: Opening,
    application: Application,
    candidate: Candidate,
    reason: string,
  ): Promise<string> {
    const draft = opening.draft as OpeningDraft
    const output = await runAgentStep(this.deps.gateway, this.deps.actions, {
      agent: AGENT,
      action: 'rejection_feedback',
      subjectRef: `application:${application.id}`,
      recordedInput: { applicationId: application.id, reason },
      call: {
        feature: 'recruiting.rejection_feedback',
        system: messageSystem(),
        prompt: messagePrompt({
          draft,
          stage: this.stageOf(opening, application.stage),
          firstName: firstName(candidate.name),
          channel: 'email',
          conversation: [],
          purpose: `Tell the candidate they will not move on in this opening. The people team's reason: ${reason}. Be kind and concrete; return it as feedback.`,
        }),
        schema: feedbackOutputSchema,
        effort: 'low',
      },
    })
    return output.feedback
  }

  async restore(
    viewer: Viewer,
    id: string,
    input: { toStage: string; reason: string },
  ): Promise<Application> {
    this.requirePeopleTeam(viewer)
    const { application, opening } = await this.requireApplication(viewer, id)
    if (application.status !== 'rejected')
      throw new RecruitingError('invalid_state', 'the application is not rejected')
    if (application.feedbackStatus === 'sent') {
      throw new RecruitingError('invalid_state', 'the candidate already got the feedback')
    }
    const to = this.stageOf(opening, input.toStage)
    if (application.rejectedBy === null) {
      await this.deps.flows.addLesson({
        flow: FLOW,
        step: 'screening',
        scopeRef: `opening:${opening.id}`,
        kind: 'correction',
        lesson: `The agent rejected a candidate at ${application.rejectedStage} for "${application.rejectionReason}", and a person moved them back because: ${input.reason}`,
        authorId: viewer.personId,
      })
    }
    const who = await this.nameOf(viewer.personId)
    await this.event(
      id,
      viewer.personId,
      'restored',
      `${who} trouxe de volta para ${to.name}: ${input.reason}`,
      {
        to: to.key,
      },
    )
    return this.deps.store.updateApplication(id, {
      status: 'active',
      stage: to.key,
      rejectedAt: null,
      rejectedStage: null,
      rejectionReason: null,
      rejectedBy: null,
      feedback: null,
      feedbackStatus: null,
    })
  }

  async hire(viewer: Viewer, id: string): Promise<Application> {
    this.requirePeopleTeam(viewer)
    const { application } = await this.requireApplication(viewer, id)
    if (application.status !== 'active' || application.stage !== 'offer') {
      throw new RecruitingError('invalid_state', 'only an application at the offer stage is hired')
    }
    const who = await this.nameOf(viewer.personId)
    await this.event(id, viewer.personId, 'hired', `${who} marcou a contratação`)
    return this.deps.store.updateApplication(id, { status: 'hired' })
  }

  async sendFeedback(viewer: Viewer, openingId: string, applicationIds: string[]): Promise<number> {
    this.requirePeopleTeam(viewer)
    const opening = await this.requireOpening(viewer, openingId)
    const pending = await this.deps.store.listApplications({
      openingId: opening.id,
      feedbackStatus: 'pending',
    })
    const chosen = pending.filter((a) => applicationIds.includes(a.id))
    await this.deps.flows.recordApproval({
      flow: FLOW,
      point: 'send_feedback',
      subjectRef: `opening:${opening.id}`,
      decision: 'approved',
      reason: `${chosen.length} devolutivas`,
      decidedBy: viewer.personId,
    })
    for (const application of chosen) {
      const body = application.feedback as string
      const { externalId } = await this.deps.messenger.send({
        channel: 'email',
        to: application.candidate.email,
        subject: opening.title,
        body,
      })
      await this.deps.store.addMessage({
        applicationId: application.id,
        channel: 'email',
        direction: 'outbound',
        body,
        externalId,
      })
      await this.deps.store.updateApplication(application.id, { feedbackStatus: 'sent' })
      await this.event(application.id, viewer.personId, 'feedback_sent', 'Devolutiva enviada por e-mail')
    }
    return chosen.length
  }

  async contact(viewer: Viewer, id: string, purpose?: string): Promise<Application> {
    const { application, opening, candidate } = await this.requireApplication(viewer, id)
    if (application.status !== 'active')
      throw new RecruitingError('invalid_state', 'the application is not active')
    await this.requireAct(viewer, opening, this.ownerToAct(this.stageOf(opening, application.stage)))
    await this.converse(opening, application, candidate, purpose ?? 'Start the conversation for this stage.')
    return (await this.deps.store.getApplication(id)) as Application
  }

  async receiveMessage(
    id: string,
    input: { channel: 'whatsapp' | 'email'; body: string },
  ): Promise<Application> {
    const loaded = await this.loadApplication(id)
    if (!loaded) throw new RecruitingError('not_found', 'application not found')
    const { application, opening, candidate } = loaded
    await this.deps.store.addMessage({
      applicationId: id,
      channel: input.channel,
      direction: 'inbound',
      body: input.body,
      externalId: null,
    })
    if (application.status !== 'active' || this.stageOf(opening, application.stage).owner !== 'agent')
      return application
    await this.converse(opening, application, candidate, 'Answer the last message of the candidate.')
    return (await this.deps.store.getApplication(id)) as Application
  }

  private async loadApplication(id: string) {
    const application = await this.deps.store.getApplication(id)
    if (!application) return undefined
    const opening = await this.deps.store.getOpening(application.openingId)
    const candidate = await this.deps.store.getCandidate(application.candidateId)
    if (!opening || !candidate) return undefined
    return { application, opening, candidate }
  }

  private async converse(opening: Opening, application: Application, candidate: Candidate, purpose: string) {
    const draft = opening.draft as OpeningDraft
    const stage = this.stageOf(opening, application.stage)
    const channel = candidate.phone ? 'whatsapp' : 'email'
    const history = await this.deps.store.listMessages(application.id)
    const lessons = await this.lessons(opening, 'conversation')
    const output = await runAgentStep(this.deps.gateway, this.deps.actions, {
      agent: AGENT,
      action: 'conversation',
      subjectRef: `application:${application.id}`,
      recordedInput: {
        applicationId: application.id,
        stage: stage.key,
        messageIds: history.map((m) => m.id),
      },
      call: {
        feature: 'recruiting.conversation',
        system: messageSystem(),
        prompt: [
          messagePrompt({
            draft,
            stage,
            firstName: firstName(candidate.name),
            channel,
            conversation: history.map((m) => ({ direction: m.direction, body: m.body })),
            purpose,
          }),
          lessons.length
            ? `Instructions from the people team for this opening:\n${lessons.map((l) => `- ${l}`).join('\n')}`
            : '',
        ]
          .filter(Boolean)
          .join('\n\n'),
        schema: conversationOutputSchema,
        effort: 'low',
      },
    })
    const { externalId } = await this.deps.messenger.send({
      channel,
      to: channel === 'whatsapp' ? (candidate.phone as string) : candidate.email,
      subject: opening.title,
      body: output.reply,
    })
    await this.deps.store.addMessage({
      applicationId: application.id,
      channel,
      direction: 'outbound',
      body: output.reply,
      externalId,
    })
    if (stage.owner !== 'agent' || output.decision === 'continue') return
    if (output.decision === 'reject') {
      await this.event(application.id, null, 'rejected', `IA encerrou em ${stage.name}: ${output.reason}`, {
        stage: stage.key,
      })
      const feedback = await this.writeFeedback(opening, application, candidate, output.reason)
      await this.deps.store.updateApplication(application.id, {
        status: 'rejected',
        rejectedAt: this.now().toISOString(),
        rejectedStage: stage.key,
        rejectionReason: output.reason,
        feedback,
        feedbackStatus: 'pending',
      })
      return
    }
    const index = opening.stages.findIndex((s) => s.key === stage.key)
    const next = opening.stages[index + 1]
    if (!next) return
    await this.event(
      application.id,
      null,
      'moved',
      `IA moveu de ${stage.name} para ${next.name}: ${output.reason}`,
      {
        from: stage.key,
        to: next.key,
      },
    )
    const moved = await this.deps.store.updateApplication(application.id, { stage: next.key })
    if (next.schedulesInterview) {
      await this.book(opening, moved, candidate, null, {}).catch((error) =>
        console.error(
          `booking failed for application ${moved.id}`,
          error instanceof Error ? error.message : error,
        ),
      )
    }
  }

  private interviewersFor(opening: Opening, stage: Stage, extra: string[] = []): string[] {
    const owner = stage.owner === 'leader' ? opening.hiringManagerId : opening.peoplePartnerId
    return [...new Set([...(owner ? [owner] : []), ...extra])]
  }

  private async freeTimes(opening: Opening, stage: Stage, extraInterviewers: string[] = []) {
    if (!stage.schedulesInterview) throw new RecruitingError('invalid_state', 'this stage has no interview')
    const interviewers = this.interviewersFor(opening, stage, extraInterviewers)
    if (interviewers.length === 0) throw new RecruitingError('invalid_state', 'nobody to run this interview')
    const from = this.now()
    const to = new Date(from.getTime() + 14 * 24 * 60 * 60 * 1000)
    const busy = await this.deps.calendar.busy(interviewers, from.toISOString(), to.toISOString())
    return {
      interviewers,
      slots: freeSlots({
        busy,
        from: new Date(from.getTime() + 2 * 60 * 60 * 1000),
        days: 14,
        durationMinutes: interviewMinutes[stage.key] ?? 60,
        hours: this.hours,
      }),
    }
  }

  async slots(viewer: Viewer, id: string, extraInterviewers: string[] = []) {
    const { application, opening } = await this.requireApplication(viewer, id)
    return this.freeTimes(opening, this.stageOf(opening, application.stage), extraInterviewers)
  }

  async schedule(
    viewer: Viewer,
    id: string,
    input: { startsAt?: string; extraInterviewers?: string[] } = {},
  ): Promise<Interview> {
    const { application, opening, candidate } = await this.requireApplication(viewer, id)
    if (application.status !== 'active')
      throw new RecruitingError('invalid_state', 'the application is not active')
    await this.requireAct(viewer, opening, this.ownerToAct(this.stageOf(opening, application.stage)))
    return this.book(opening, application, candidate, viewer.personId, input)
  }

  private async book(
    opening: Opening,
    application: Application,
    candidate: Candidate,
    actorId: string | null,
    input: { startsAt?: string; extraInterviewers?: string[] },
  ): Promise<Interview> {
    const stage = this.stageOf(opening, application.stage)
    const { interviewers, slots } = await this.freeTimes(opening, stage, input.extraInterviewers)
    const wanted = input.startsAt ? Date.parse(input.startsAt) : null
    const slot = wanted === null ? slots[0] : slots.find((s) => Date.parse(s.startsAt) === wanted)
    if (!slot) throw new RecruitingError('no_slot', 'no free time for everyone at that time')
    const { eventId } = await this.deps.calendar.createEvent({
      title: `${stage.name} · ${opening.title} · ${candidate.name}`,
      description: application.screening?.summary ?? opening.title,
      startsAt: slot.startsAt,
      endsAt: slot.endsAt,
      attendeePersonIds: interviewers,
      guestEmails: [candidate.email],
    })
    const interview = await this.deps.store.addInterview({
      applicationId: application.id,
      stage: stage.key,
      startsAt: slot.startsAt,
      endsAt: slot.endsAt,
      interviewerIds: interviewers,
      calendarEventId: eventId,
    })
    const when = formatLocal(slot.startsAt, this.hours)
    const channel = candidate.phone ? 'whatsapp' : 'email'
    const body = `Oi, ${firstName(candidate.name)}! Marcamos a etapa ${stage.name} da vaga ${opening.title} para ${when}. O convite com o link chegou no seu e-mail. Se o horário não der, responda esta mensagem.`
    const { externalId } = await this.deps.messenger.send({
      channel,
      to: channel === 'whatsapp' ? (candidate.phone as string) : candidate.email,
      subject: opening.title,
      body,
    })
    await this.deps.store.addMessage({
      applicationId: application.id,
      channel,
      direction: 'outbound',
      body,
      externalId,
    })
    await this.event(application.id, actorId, 'interview_scheduled', `${stage.name} marcada para ${when}`, {
      interviewId: interview.id,
    })
    return interview
  }

  private async nameOf(personId: string): Promise<string> {
    const person = await this.deps.core.getPerson(personId)
    return person?.preferredName ?? person?.name ?? 'Alguém'
  }
}
