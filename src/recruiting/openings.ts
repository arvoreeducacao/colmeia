import { z } from 'zod'
import { runAgentStep } from '../agents/actions.js'
import type { Viewer } from '../core/types.js'
import { isPeopleTeam } from '../flows/policy.js'
import { recruitingTemplate } from '../flows/recruiting.js'
import type { TrialKind } from '../flows/types.js'
import { AGENT, FLOW, logFailure, type RecruitingContext, RecruitingError } from './context.js'
import { similarHistory } from './history.js'
import { draftPrompt, draftSystem, intakePrompt, intakeSystem, type LeaderChoice } from './prompts.js'
import { trialNames } from './trials/invites.js'
import {
  type IntakeAnswer,
  intakeQuestionSchema,
  intakeSuggestionSchema,
  type Opening,
  type OpeningDraft,
  type OpeningText,
  openingDraftSchema,
} from './types.js'

const intakeOutputSchema = z.object({
  title: z.string().min(1),
  teamName: z.string().min(1).nullable(),
  previousOpeningId: z.string().nullable(),
  hiringManagerId: z.string().nullable(),
  questions: z
    .array(
      intakeQuestionSchema.extend({
        field: z.string().min(1).max(40).nullable(),
        suggestion: intakeSuggestionSchema.nullable(),
      }),
    )
    .max(3),
})

export function slugify(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

const words = (text: string) =>
  new Set(
    slugify(text)
      .split('-')
      .filter((word) => word.length > 2),
  )

export function titleSimilarity(a: string, b: string): number {
  const left = words(a)
  const right = words(b)
  let shared = 0
  for (const word of left) if (right.has(word)) shared++
  return shared / Math.max(1, Math.min(left.size, right.size))
}

export const draftPreviewFields = [
  'title',
  'teamName',
  'headcount',
  'workplace',
  'contract',
  'pay',
  'summary',
] as const
export type DraftPreviewField = (typeof draftPreviewFields)[number]
export type DraftListener = (field: DraftPreviewField, value: unknown) => void

const isPreviewField = (key: string): key is DraftPreviewField =>
  (draftPreviewFields as readonly string[]).includes(key)

function previewEntries(listen: DraftListener | undefined, only: readonly DraftPreviewField[]) {
  if (!listen) return undefined
  return (key: string, value: unknown) => {
    if (!isPreviewField(key) || !only.includes(key)) return
    if (!openingDraftSchema.shape[key].safeParse(value).success) return
    listen(key, value)
  }
}

export type OpeningHooks = { onOpened?: (opening: Opening) => Promise<unknown> }

export class OpeningsService {
  constructor(
    private readonly ctx: RecruitingContext,
    private readonly hooks: OpeningHooks = {},
  ) {}

  async requestOpening(
    viewer: Viewer,
    input: { text: string; hiringManagerId?: string; teamId?: string | null },
    listen?: DraftListener,
  ): Promise<Opening> {
    const { core, store, gateway, actions } = this.ctx.deps
    const askedManagerId = input.hiringManagerId ?? viewer.personId
    const asked = await core.getPerson(askedManagerId)
    if (!asked || asked.status === 'offboarded') {
      throw new RecruitingError('invalid_input', 'unknown hiring manager')
    }
    if (!isPeopleTeam(viewer)) {
      const allowed =
        askedManagerId === viewer.personId
          ? (await core.directReports(viewer.personId)).length > 0
          : await core.isLeaderOf(viewer.personId, askedManagerId)
      if (!allowed)
        throw new RecruitingError('forbidden', 'only leaders and the people team ask for openings')
    }
    const leaders =
      input.hiringManagerId === undefined && isPeopleTeam(viewer) ? await this.leaderChoices() : []
    const requester = await core.getPerson(viewer.personId)
    const earlier = (await store.listOpenings()).filter((o) => o.draft !== null).slice(0, 30)
    const intake = await runAgentStep(gateway, actions, {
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
          leaders,
        }),
        schema: intakeOutputSchema,
        effort: 'low',
      },
      onEntry: previewEntries(listen, ['title', 'teamName']),
    })
    const previous = earlier.find((o) => o.id === intake.previousOpeningId) ?? null
    const named = leaders.find((leader) => leader.id === intake.hiringManagerId)
    const manager = (named ? await core.getPerson(named.id) : null) ?? asked
    const created = await store.createOpening({
      title: intake.title,
      teamId: input.teamId ?? manager.teamId,
      teamName: intake.teamName ?? previous?.teamName ?? null,
      hiringManagerId: manager.id,
      requestedBy: viewer.personId,
      previousOpeningId: previous?.id ?? null,
      requestText: input.text,
      stages: recruitingTemplate.stages,
      flowTemplate: recruitingTemplate.key,
      flowVersion: recruitingTemplate.version,
    })
    const questions = intake.questions.map((question) => ({
      ...question,
      suggestion:
        question.suggestion && question.suggestion.option < question.options.length
          ? question.suggestion
          : null,
    }))
    const opening = await store.updateOpening(created.id, {
      intake: { questions, answers: [] },
    })
    return intake.questions.length > 0 ? opening : this.draft(opening, null, listen)
  }

  async leaders(viewer: Viewer): Promise<LeaderChoice[]> {
    this.ctx.requirePeopleTeam(viewer)
    const choices = await this.leaderChoices()
    return choices.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
  }

  async changeManager(viewer: Viewer, id: string, managerId: string): Promise<Opening> {
    this.ctx.requirePeopleTeam(viewer)
    const opening = await this.ctx.requireOpening(viewer, id)
    if (!['intake', 'awaiting_approval', 'changes_requested'].includes(opening.status)) {
      throw new RecruitingError('invalid_state', 'the leader changes only before the opening opens')
    }
    if (!(await this.leaderChoices()).some((leader) => leader.id === managerId)) {
      throw new RecruitingError('invalid_input', 'unknown leader')
    }
    if (opening.hiringManagerId === managerId) return opening
    return this.ctx.deps.store.updateOpening(id, { hiringManagerId: managerId })
  }

  private async leaderChoices(): Promise<LeaderChoice[]> {
    const { core } = this.ctx.deps
    const [people, teams] = await Promise.all([core.listPeople({ status: 'active' }), core.listTeams()])
    const leading = new Set(people.flatMap((person) => (person.leaderId ? [person.leaderId] : [])))
    for (const team of teams) if (team.leadId) leading.add(team.leadId)
    return people
      .filter((person) => leading.has(person.id))
      .map((person) => ({
        id: person.id,
        name: person.preferredName ?? person.name,
        teams: teams.filter((team) => team.leadId === person.id).map((team) => team.name),
      }))
  }

  async answerIntake(
    viewer: Viewer,
    id: string,
    answers: IntakeAnswer[],
    listen?: DraftListener,
  ): Promise<Opening> {
    const opening = await this.ctx.requireOpening(viewer, id)
    if (opening.status !== 'intake') {
      throw new RecruitingError('invalid_state', 'the opening is not waiting for answers')
    }
    const asked = viewer.personId === opening.requestedBy || viewer.personId === opening.hiringManagerId
    if (!asked && !isPeopleTeam(viewer)) {
      throw new RecruitingError('forbidden', 'only who asked for the opening answers')
    }
    const known = new Set(opening.intake.questions.map((q) => q.id))
    if (answers.some((a) => !known.has(a.questionId))) {
      throw new RecruitingError('invalid_input', 'unknown question')
    }
    const answered = new Map(opening.intake.answers.map((a) => [a.questionId, a]))
    for (const answer of answers) answered.set(answer.questionId, answer)
    const merged = [...answered.values()]
    const updated = await this.ctx.deps.store.updateOpening(id, {
      intake: { ...opening.intake, answers: merged },
    })
    return merged.length < known.size ? updated : this.draft(updated, null, listen)
  }

  private async draft(
    opening: Opening,
    changeRequest: string | null,
    listen?: DraftListener,
  ): Promise<Opening> {
    const { core, store, gateway, actions, openingHistory } = this.ctx.deps
    const previous = opening.previousOpeningId ? await store.getOpening(opening.previousOpeningId) : undefined
    const known = (await store.listPastDescriptions())
      .map((description) => ({ description, score: titleSimilarity(description.title, opening.title) }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score)
    const { descriptions: pastDescriptions, rejections: pastRejections } = await similarHistory(
      openingHistory,
      opening.title,
      known,
    )
    const teamSize = opening.teamId
      ? (await core.listPeople({ teamId: opening.teamId, status: 'active' })).length
      : null
    const questions = new Map(opening.intake.questions.map((q) => [q.id, q.question]))
    const draft = await runAgentStep(gateway, actions, {
      agent: AGENT,
      action: 'opening_draft',
      subjectRef: `opening:${opening.id}`,
      recordedInput: {
        openingId: opening.id,
        pastDescriptionIds: pastDescriptions.map((d) => d.id),
        pastRejections,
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
          pastRejections,
          teamSize,
          lessons: await this.ctx.lessons(opening, 'opening_draft'),
          changeRequest,
        }),
        schema: openingDraftSchema,
        effort: 'medium',
      },
      onEntry: previewEntries(listen, draftPreviewFields),
    })
    return store.updateOpening(opening.id, {
      draft,
      title: draft.title,
      teamName: draft.teamName ?? opening.teamName,
      headcount: draft.headcount,
      status: 'awaiting_approval',
    })
  }

  async editDraft(viewer: Viewer, id: string, changes: Partial<OpeningDraft>): Promise<Opening> {
    this.ctx.requirePeopleTeam(viewer)
    const opening = await this.ctx.requireOpening(viewer, id)
    if (!opening.draft || !['awaiting_approval', 'changes_requested'].includes(opening.status)) {
      throw new RecruitingError('invalid_state', 'only a draft waiting for approval can change')
    }
    const parsed = openingDraftSchema.safeParse({ ...opening.draft, ...changes })
    if (!parsed.success) throw new RecruitingError('invalid_input', 'the draft does not match the schema')
    return this.ctx.deps.store.updateOpening(id, {
      draft: parsed.data,
      title: parsed.data.title,
      teamName: parsed.data.teamName,
      headcount: parsed.data.headcount,
    })
  }

  async editText(viewer: Viewer, id: string, text: OpeningText): Promise<Opening> {
    this.ctx.requirePeopleTeam(viewer)
    const opening = await this.ctx.requireOpening(viewer, id)
    if (!opening.draft || !['awaiting_approval', 'changes_requested', 'open'].includes(opening.status)) {
      throw new RecruitingError(
        'invalid_state',
        'the text changes while the opening waits for approval or is open',
      )
    }
    return this.ctx.deps.store.updateOpening(id, {
      draft: { ...opening.draft, ...text },
      title: text.title,
    })
  }

  async decideOpening(
    viewer: Viewer,
    id: string,
    input: { decision: 'approve' | 'request_changes'; reason?: string | null },
  ): Promise<Opening> {
    const { store, flows } = this.ctx.deps
    this.ctx.requirePeopleTeam(viewer)
    const opening = await this.ctx.requireOpening(viewer, id)
    if (!['awaiting_approval', 'changes_requested'].includes(opening.status) || !opening.draft) {
      throw new RecruitingError('invalid_state', 'the opening is not waiting for approval')
    }
    const subjectRef = `opening:${id}`
    if (input.decision === 'approve') {
      await flows.recordApproval({
        flow: FLOW,
        point: 'open_opening',
        subjectRef,
        decision: 'approved',
        reason: input.reason ?? null,
        decidedBy: viewer.personId,
      })
      const opened = await store.updateOpening(id, {
        status: 'open',
        slug: await this.uniqueSlug(opening.draft.title),
        peoplePartnerId: viewer.personId,
        publishedAt: this.ctx.now().toISOString(),
      })
      this.hooks.onOpened?.(opened).catch(logFailure('opening opened', id))
      return opened
    }
    const reason = input.reason?.trim()
    if (!reason) throw new RecruitingError('invalid_input', 'say what to change')
    await flows.recordApproval({
      flow: FLOW,
      point: 'open_opening',
      subjectRef,
      decision: 'rejected',
      reason,
      decidedBy: viewer.personId,
    })
    await flows.addLesson({
      flow: FLOW,
      step: 'opening_draft',
      scopeRef: subjectRef,
      kind: 'correction',
      lesson: reason,
      authorId: viewer.personId,
    })
    const waiting = await store.updateOpening(id, { status: 'changes_requested' })
    return this.draft(waiting, reason)
  }

  private async uniqueSlug(title: string): Promise<string> {
    const base = slugify(title) || 'vaga'
    let slug = base
    for (let n = 2; await this.ctx.deps.store.slugTaken(slug); n++) slug = `${base}-${n}`
    return slug
  }

  async closeOpening(viewer: Viewer, id: string): Promise<Opening> {
    this.ctx.requirePeopleTeam(viewer)
    const opening = await this.ctx.requireOpening(viewer, id)
    if (opening.status === 'closed') return opening
    return this.ctx.deps.store.updateOpening(id, { status: 'closed', closedAt: this.ctx.now().toISOString() })
  }

  async teach(viewer: Viewer, id: string, step: 'screening' | 'conversation', lesson: string): Promise<void> {
    const opening = await this.ctx.requireOpening(viewer, id)
    await this.ctx.requireAct(viewer, opening, 'leader')
    await this.ctx.deps.flows.addLesson({
      flow: FLOW,
      step,
      scopeRef: `opening:${id}`,
      kind: 'instruction',
      lesson,
      authorId: viewer.personId,
    })
  }

  async addTrial(
    viewer: Viewer,
    id: string,
    input: { kind: TrialKind; after: string; minScore: number | null },
  ): Promise<Opening> {
    const opening = await this.ctx.requireOpening(viewer, id)
    await this.ctx.requireAct(viewer, opening, 'leader')
    if (opening.status === 'closed') throw new RecruitingError('invalid_state', 'the opening is closed')
    if (opening.stages.some((stage) => stage.trial === input.kind || stage.key === input.kind)) {
      throw new RecruitingError('duplicate', 'the opening already has this trial')
    }
    const index = opening.stages.findIndex((stage) => stage.key === input.after)
    if (index < 0 || index >= opening.stages.length - 1) {
      throw new RecruitingError('invalid_input', 'the trial goes after a stage and before the last one')
    }
    const stages = [...opening.stages]
    stages.splice(index + 1, 0, {
      key: input.kind,
      name: trialNames[input.kind],
      owner: 'agent',
      passRule: input.minScore === null ? null : `nota ${String(input.minScore).replace('.', ',')} ou mais`,
      minScore: input.minScore,
      schedulesInterview: false,
      trial: input.kind,
    })
    return this.ctx.deps.store.updateOpening(id, { stages })
  }

  async removeTrial(viewer: Viewer, id: string, kind: TrialKind): Promise<Opening> {
    const opening = await this.ctx.requireOpening(viewer, id)
    await this.ctx.requireAct(viewer, opening, 'leader')
    const stage = opening.stages.find((s) => s.trial === kind)
    if (!stage) throw new RecruitingError('not_found', 'the opening has no such trial')
    const waiting = await this.ctx.deps.store.listApplications({
      openingId: id,
      stage: stage.key,
      status: 'active',
    })
    if (waiting.length > 0) throw new RecruitingError('invalid_state', 'candidates are in this trial')
    return this.ctx.deps.store.updateOpening(id, { stages: opening.stages.filter((s) => s !== stage) })
  }
}
