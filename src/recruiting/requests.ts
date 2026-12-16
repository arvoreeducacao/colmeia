import { z } from 'zod'
import type { AgentAction } from '../agents/actions.js'
import type { Viewer } from '../core/types.js'
import type { Lesson } from '../flows/store.js'
import { AGENT, FLOW, logFailure, type RecruitingContext, RecruitingError } from './context.js'
import { openingRequestPrompt, openingRequestSystem } from './prompts.js'
import type { Opening } from './types.js'

const REQUEST = 'opening_request'
const ANSWER = 'opening_answer'
const RETRY = 'opening_request_retry'
const STALE_MS = 5 * 60_000
const LEGACY_PAIR_MS = 10_000
const MINUTE = 60_000

export const lessonSteps = ['screening', 'conversation'] as const

export const openingRequestOutputSchema = z.object({
  kind: z.enum(['question', 'instruction', 'out_of_reach']),
  answer: z.string().min(1).max(800),
  lessons: z
    .array(z.object({ step: z.enum(lessonSteps), lesson: z.string().min(1).max(500) }))
    .max(lessonSteps.length),
})
export type OpeningRequestOutput = z.infer<typeof openingRequestOutputSchema>

const requestInputSchema = z.object({
  text: z.string(),
  authorId: z.string().nullable(),
  legacyLessonIds: z.array(z.string()).optional(),
})
const linkSchema = z.object({ requestId: z.string() })
const answerOutputSchema = z.object({
  kind: z.string(),
  answer: z.string(),
  lessonIds: z.array(z.string()).default([]),
})

export type OpeningRequestStatus = 'working' | 'answered' | 'failed'

export type OpeningRequest = {
  id: string
  text: string
  authorId: string | null
  at: string
  status: OpeningRequestStatus
  answer: string | null
  answeredAt: string | null
  startedAt: string
  legacyLessonIds: string[]
  lessonIds: string[]
}

const subjectOf = (openingId: string) => `opening:${openingId}`

export function threadsOf(actions: readonly AgentAction[]): OpeningRequest[] {
  const threads = new Map<string, OpeningRequest>()
  for (const action of actions) {
    if (action.action === REQUEST) {
      const input = requestInputSchema.safeParse(action.input)
      if (!input.success) continue
      threads.set(action.id, {
        id: action.id,
        text: input.data.text,
        authorId: input.data.authorId,
        at: action.occurredAt,
        status: 'working',
        answer: null,
        answeredAt: null,
        startedAt: action.occurredAt,
        legacyLessonIds: input.data.legacyLessonIds ?? [],
        lessonIds: [],
      })
      continue
    }
    const link = linkSchema.safeParse(action.input)
    const thread = link.success ? threads.get(link.data.requestId) : undefined
    if (!thread) continue
    if (action.action === RETRY) {
      thread.status = 'working'
      thread.startedAt = action.occurredAt
      continue
    }
    const output = answerOutputSchema.safeParse(action.output)
    if (action.error !== null || !output.success) {
      thread.status = 'failed'
      thread.answeredAt = action.occurredAt
      continue
    }
    thread.status = 'answered'
    thread.answer = output.data.answer
    thread.answeredAt = action.occurredAt
    thread.lessonIds = output.data.lessonIds
  }
  return [...threads.values()]
}

export function legacyRequestsOf(
  lessons: readonly Lesson[],
  claimed: ReadonlySet<string>,
  before: number,
): { text: string; authorId: string; at: string; lessonIds: string[] }[] {
  const candidates = lessons
    .filter(
      (lesson) =>
        lesson.kind === 'instruction' &&
        lesson.authorId !== null &&
        !claimed.has(lesson.id) &&
        Date.parse(lesson.createdAt) <= before,
    )
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  const used = new Set<string>()
  const found: { text: string; authorId: string; at: string; lessonIds: string[] }[] = []
  for (const screening of candidates) {
    if (screening.step !== 'screening' || used.has(screening.id)) continue
    const twin = candidates.find(
      (lesson) =>
        lesson.step === 'conversation' &&
        !used.has(lesson.id) &&
        lesson.authorId === screening.authorId &&
        lesson.lesson === screening.lesson &&
        Math.abs(Date.parse(lesson.createdAt) - Date.parse(screening.createdAt)) <= LEGACY_PAIR_MS,
    )
    if (!twin) continue
    used.add(screening.id)
    used.add(twin.id)
    found.push({
      text: screening.lesson,
      authorId: screening.authorId as string,
      at: screening.createdAt,
      lessonIds: [screening.id, twin.id],
    })
  }
  return found
}

export class OpeningRequests {
  private readonly running = new Map<string, Promise<void>>()

  constructor(private readonly ctx: RecruitingContext) {}

  private get deps() {
    return this.ctx.deps
  }

  async list(openingId: string): Promise<OpeningRequest[]> {
    return threadsOf(await this.deps.actions.list(subjectOf(openingId), [REQUEST, ANSWER, RETRY]))
  }

  async submit(viewer: Viewer, opening: Opening, text: string): Promise<OpeningRequest> {
    await this.ctx.requireAct(viewer, opening, 'leader')
    const request = await this.deps.actions.record({
      agent: AGENT,
      action: REQUEST,
      subjectRef: subjectOf(opening.id),
      input: { text, authorId: viewer.personId },
      output: undefined,
      error: null,
    })
    return this.started(opening.id, request.id)
  }

  async retry(viewer: Viewer, openingId: string, requestId: string): Promise<OpeningRequest> {
    const opening = await this.ctx.requireOpening(viewer, openingId)
    await this.ctx.requireAct(viewer, opening, 'leader')
    const thread = await this.find(opening.id, requestId)
    if (thread.status !== 'failed')
      throw new RecruitingError('invalid_state', 'the request is not waiting for a retry')
    await this.deps.actions.record({
      agent: AGENT,
      action: RETRY,
      subjectRef: subjectOf(opening.id),
      input: { requestId },
      output: undefined,
      error: null,
    })
    return this.started(opening.id, requestId)
  }

  private async started(openingId: string, requestId: string): Promise<OpeningRequest> {
    const task = this.answer(openingId, requestId)
      .catch(logFailure('opening request', requestId))
      .finally(() => this.running.delete(requestId))
    this.running.set(requestId, task)
    return this.find(openingId, requestId)
  }

  private async find(openingId: string, requestId: string): Promise<OpeningRequest> {
    const thread = (await this.list(openingId)).find((request) => request.id === requestId)
    if (!thread) throw new RecruitingError('not_found', 'request not found')
    return thread
  }

  async settled(openingId: string, requestId: string): Promise<OpeningRequest> {
    await this.running.get(requestId)
    return this.find(openingId, requestId)
  }

  async idle(): Promise<void> {
    while (this.running.size > 0) await Promise.all([...this.running.values()])
  }

  async answer(openingId: string, requestId: string): Promise<void> {
    const opening = await this.deps.store.getOpening(openingId)
    if (!opening) return
    const threads = await this.list(openingId)
    const thread = threads.find((request) => request.id === requestId)
    if (thread?.status !== 'working') return
    const base = { agent: AGENT, action: ANSWER, subjectRef: subjectOf(openingId), input: { requestId } }
    try {
      const output = await this.deps.gateway.generate({
        feature: 'recruiting.opening_request',
        system: openingRequestSystem(),
        prompt: openingRequestPrompt(await this.factsOf(opening, thread, threads)),
        schema: openingRequestOutputSchema,
        effort: 'low',
        maxTokens: 4000,
      })
      const kept = output.kind === 'instruction' ? uniqueSteps(output.lessons) : []
      await this.deps.flows.deleteLessons(thread.legacyLessonIds)
      const lessons: Lesson[] = []
      for (const lesson of kept) {
        lessons.push(
          await this.deps.flows.addLesson({
            flow: FLOW,
            step: lesson.step,
            scopeRef: subjectOf(openingId),
            kind: 'instruction',
            lesson: lesson.lesson,
            authorId: thread.authorId,
          }),
        )
      }
      await this.deps.actions.record({
        ...base,
        output: {
          kind: output.kind,
          answer: output.answer,
          lessonIds: lessons.map((lesson) => lesson.id),
          steps: lessons.map((lesson) => lesson.step),
        },
        error: null,
      })
    } catch (error) {
      await this.deps.actions.record({
        ...base,
        output: undefined,
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }

  async sweep(): Promise<number> {
    const now = this.ctx.now().getTime()
    let answered = 0
    for (const opening of await this.deps.store.listOpenings({ status: 'open' })) {
      await this.adoptLegacy(opening, now)
      const stale = (await this.list(opening.id)).filter(
        (request) => request.status === 'working' && Date.parse(request.startedAt) <= now - STALE_MS,
      )
      for (const request of stale) {
        await this.answer(opening.id, request.id)
        answered += 1
      }
    }
    return answered
  }

  private async adoptLegacy(opening: Opening, now: number): Promise<void> {
    const threads = await this.list(opening.id)
    const claimed = new Set(threads.flatMap((request) => [...request.legacyLessonIds, ...request.lessonIds]))
    const lessons = await this.deps.flows.listLessonsOfScopes({
      flow: FLOW,
      scopeRefs: [subjectOf(opening.id)],
      limit: 200,
    })
    for (const legacy of legacyRequestsOf(lessons, claimed, now - STALE_MS)) {
      await this.deps.actions.record({
        agent: AGENT,
        action: REQUEST,
        subjectRef: subjectOf(opening.id),
        input: { text: legacy.text, authorId: legacy.authorId, legacyLessonIds: legacy.lessonIds },
        output: undefined,
        error: null,
        occurredAt: legacy.at,
      })
    }
  }

  private async factsOf(opening: Opening, thread: OpeningRequest, threads: readonly OpeningRequest[]) {
    const { core, store } = this.deps
    const [author, manager, partner, counts, events, screening, conversation] = await Promise.all([
      thread.authorId ? core.getPerson(thread.authorId) : Promise.resolve(undefined),
      core.getPerson(opening.hiringManagerId),
      opening.peoplePartnerId ? core.getPerson(opening.peoplePartnerId) : Promise.resolve(undefined),
      store.stageCounts([opening.id]),
      store.listOpeningEvents(opening.id, { limit: 20 }),
      this.ctx.lessons(opening, 'screening'),
      this.ctx.lessons(opening, 'conversation'),
    ])
    const nameOf = (person: { name: string; preferredName: string | null } | undefined, fallback: string) =>
      person ? (person.preferredName ?? person.name) : fallback
    const managerName = nameOf(manager, 'a gestora ou o gestor da vaga')
    const stageCounts = counts.get(opening.id) ?? []
    const count = (stage: string, status: string) =>
      stageCounts.filter((c) => c.stage === stage && c.status === status).reduce((sum, c) => sum + c.count, 0)
    const own = new Set(thread.legacyLessonIds.length > 0 ? [thread.text] : [])
    const local = (iso: string) => localTime(iso, this.ctx.hours.utcOffsetMinutes)
    const before = threads.filter((request) => request.at < thread.at).slice(-5)
    return {
      now: local(this.ctx.now().toISOString()),
      request: { text: thread.text, authorName: nameOf(author, 'uma pessoa'), sentAt: local(thread.at) },
      opening: {
        title: opening.title,
        teamName: opening.teamName,
        headcount: opening.headcount,
        publishedAt: opening.publishedAt ? local(opening.publishedAt) : null,
        managerName,
        partnerName: nameOf(partner, 'o time de Gente'),
      },
      draft: opening.draft,
      stages: opening.stages.map((stage) => ({
        name: stage.name,
        runBy: stage.owner === 'agent' ? 'AI' : stage.owner === 'leader' ? managerName : 'people team',
        passRule: stage.passRule,
        activeNow: count(stage.key, 'active'),
        rejectedHere: count(stage.key, 'rejected'),
        hiredHere: count(stage.key, 'hired'),
      })),
      applications: stageCounts.filter((c) => c.status !== 'withdrawn').reduce((sum, c) => sum + c.count, 0),
      lessons: {
        screening: screening.filter((lesson) => !own.has(lesson)),
        conversation: conversation.filter((lesson) => !own.has(lesson)),
      },
      activity: events.map((event) => ({ at: local(event.occurredAt), summary: event.summary })),
      earlier: before.map((request) => ({
        at: local(request.at),
        request: request.text,
        answer: request.answer,
      })),
    }
  }
}

function uniqueSteps(lessons: OpeningRequestOutput['lessons']): OpeningRequestOutput['lessons'] {
  const seen = new Set<string>()
  return lessons.filter((lesson) => {
    if (seen.has(lesson.step)) return false
    seen.add(lesson.step)
    return true
  })
}

export function localTime(iso: string, utcOffsetMinutes: number): string {
  const shifted = new Date(Date.parse(iso) + utcOffsetMinutes * MINUTE).toISOString()
  return `${shifted.slice(0, 10)} ${shifted.slice(11, 16)}`
}
