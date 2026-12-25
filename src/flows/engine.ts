import { randomUUID } from 'node:crypto'
import type { AgentActionLog } from '../agents/actions.js'
import { type ModelGateway, ModelGatewayError } from '../agents/gateway.js'
import { chainAbove } from '../core/org.js'
import type { CoreStore } from '../core/store.js'
import type { Viewer } from '../core/types.js'
import type { RequestBoard } from './board.js'
import { handoffActionKeys } from './handoff.js'
import {
  canStart,
  type FlowApprover,
  type FlowDefinition,
  type FlowKind,
  type FlowOwner,
  type FlowPlan,
  type FlowRequest,
  type FlowStep,
  type FlowTemplate,
  finishedStep,
  flowDefinitionSchema,
  IMPORT_PREFIX,
  type ImportedItems,
  importedStep,
  type RequestSource,
  stepDates,
  type WaitingStep,
  waitingSteps,
} from './model.js'
import {
  canDecide,
  canDoStep,
  canFollowRequest,
  canManageTemplates,
  type RequestSubject,
  readsPeopleNotes,
  requestShownTo,
} from './permissions.js'
import { type PlanCandidate, type PlanChoice, suggestChanges, wholePlan, writePlan } from './planner.js'
import { isPeopleTeam } from './policy.js'
import type { FlowRequestStore, PlannedStep } from './request-store.js'
import { signDocuments } from './step-document.js'
import type { FlowStore } from './store.js'
import { draftOf, type FlowTemplateStore, publishedOf } from './template-store.js'

export type FlowErrorCode =
  | 'not_found'
  | 'forbidden'
  | 'invalid_state'
  | 'invalid_input'
  | 'no_template'
  | 'unknown_action'
  | 'agents_off'

export class FlowError extends Error {
  constructor(
    readonly code: FlowErrorCode,
    message: string,
    readonly details: unknown = undefined,
  ) {
    super(message)
    this.name = 'FlowError'
  }
}

export type ActionContext = {
  request: FlowRequest
  step: FlowStep
  definition: FlowDefinition
  lessons: string[]
  now: Date
  today: string
}

export type ActionResult = {
  status: 'done' | 'waiting' | 'skipped'
  note: string
  output?: unknown
  wakeAt?: Date | null
  anchorDate?: string | null
  personId?: string
  title?: string
}

export type FlowAction = {
  key: string
  name: string
  run(ctx: ActionContext): Promise<ActionResult>
  approved?(ctx: ActionContext & { approverId: string }): Promise<Partial<ActionResult> | undefined>
  needsConfirmation?: boolean
  returnsTo?: string
  completed?(ctx: ActionContext & { completedBy: string }): Promise<StepNotePatch | undefined>
}

export type KindAgent = {
  kind: FlowKind
  actions: readonly FlowAction[]
  starters?: readonly { name: string; definition: FlowDefinition }[]
  confidential?: boolean
  leaderAboveRequester?: boolean
  hiddenFromLeaders?(request: FlowRequest, steps: readonly FlowStep[]): boolean
  planApprover?(request: FlowRequest, chosen: FlowApprover | null): FlowApprover | null
  requesterCancels?(request: FlowRequest): boolean
  suits?(request: FlowRequest): Promise<(definition: FlowDefinition) => boolean>
  outputFor?(viewer: Viewer, step: FlowStep): unknown
  subject?(request: FlowRequest): Promise<string>
  subjectFor?(viewer: Viewer, personId: string | null): Promise<string>
  cancelled?(request: FlowRequest): Promise<void>
}

export type StartInput = {
  kind: FlowKind
  subjectRef: string
  personId?: string | null
  title: string
  text: string
  requestedBy?: string | null
  source: RequestSource
  anchorDate?: string | null
}

export type ImportInput = {
  kind: FlowKind
  templateId: string
  ref: string
  title: string
  text: string
  anchorDate: string | null
  personId: string | null
  steps: (ImportedItems & { key: string })[]
}

export type FlowEngineDeps = {
  templates: FlowTemplateStore
  requests: FlowRequestStore
  flows: FlowStore
  core: CoreStore
  gateway: ModelGateway
  actions: AgentActionLog
  board?: RequestBoard
  daysOff?: () => Promise<string[]>
  now?: () => Date
  timeZone?: string
}

export type StepNotePatch = { note?: string; output?: unknown }

export type StepView = FlowStep & { canAct: boolean; canDecide: boolean }

export type RequestView = {
  request: FlowRequest
  template: { id: string; name: string; version: number } | null
  steps: StepView[]
  approvals: Awaited<ReturnType<FlowStore['listApprovals']>>
  canDecidePlan: boolean
}

export type DraftTest = {
  requestId: string
  title: string
  plan: FlowPlan
  steps: {
    key: string
    name: string
    owner: FlowOwner
    approval: FlowApprover | null
    dueDate: string | null
    skipped: boolean
  }[]
}

const ownerLabel: Record<FlowOwner, string> = {
  agent: 'a IA',
  people_team: 'Gente',
  leader: 'a liderança',
  payroll: 'o DP',
  person: 'a pessoa',
}

export const requestRef = (id: string) => `flow_request:${id}`
export const templateRef = (id: string) => `flow_template:${id}`
const kindRef = (kind: FlowKind) => `flow:${kind}`

export function localDate(at: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(at)
}

const shortError = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 300)

export class FlowEngine {
  private readonly agents = new Map<FlowKind, KindAgent>()
  private readonly queues = new Map<string, Promise<unknown>>()
  private readonly finishedSeen = new Map<string, number>()
  private ticker: NodeJS.Timeout | null = null
  private ticking = false
  readonly now: () => Date
  private readonly timeZone: string

  constructor(private readonly deps: FlowEngineDeps) {
    this.now = deps.now ?? (() => new Date())
    this.timeZone = deps.timeZone ?? 'America/Sao_Paulo'
  }

  registerAgent(agent: KindAgent): void {
    this.agents.set(agent.kind, agent)
  }

  addActions(kind: FlowKind, actions: readonly FlowAction[]): void {
    const agent = this.agents.get(kind)
    if (!agent) throw new Error(`no agent for ${kind}`)
    const known = new Set(agent.actions.map((action) => action.key))
    this.agents.set(kind, {
      ...agent,
      actions: [...agent.actions, ...actions.filter((a) => !known.has(a.key))],
    })
  }

  actionsOf(kind: FlowKind): { key: string; name: string }[] {
    return (this.agents.get(kind)?.actions ?? []).map((action) => ({ key: action.key, name: action.name }))
  }

  today(): string {
    return localDate(this.now(), this.timeZone)
  }

  async seedStarters(): Promise<number> {
    let created = 0
    for (const agent of this.agents.values()) {
      if (!agent.starters?.length || (await this.deps.templates.countOfKind(agent.kind)) > 0) continue
      for (const starter of agent.starters) {
        await this.deps.templates.create({
          kind: agent.kind,
          name: starter.name,
          definition: starter.definition,
          createdBy: null,
          publish: true,
        })
        created += 1
      }
    }
    return created
  }

  findOpen(kind: FlowKind, subjectRef: string): Promise<FlowRequest | undefined> {
    return this.deps.requests.findOpen(kind, subjectRef)
  }

  async start(input: StartInput): Promise<FlowRequest> {
    const { request, created } = await this.deps.requests.create({
      kind: input.kind,
      subjectRef: input.subjectRef,
      personId: input.personId ?? null,
      title: input.title,
      requestText: input.text,
      requestedBy: input.requestedBy ?? null,
      source: input.source,
      anchorDate: input.anchorDate ?? null,
    })
    if (!created) return request
    return this.serial(request.id, async () => {
      const planned = await this.plan(request)
      if (planned.status === 'failed') return planned
      await this.openCard(planned)
      return planned
    }).then(async (planned) => {
      if (planned.status === 'running') await this.advance(planned.id)
      return (await this.deps.requests.get(planned.id)) as FlowRequest
    })
  }

  async startFromViewer(
    viewer: Viewer,
    input: { kind: FlowKind; text: string; personId: string | null; source?: RequestSource },
  ) {
    const text = input.text.trim()
    if (!text) throw new FlowError('invalid_input', 'the request needs a text')
    const person = input.personId ? await this.deps.core.getPerson(input.personId) : undefined
    if (input.personId && !person) throw new FlowError('not_found', 'person not found')
    const kindName: Record<FlowKind, string> = {
      hiring: 'Vaga',
      admission: 'Admissão',
      position_change: 'Cargo e salário',
      time_off: 'Férias e ausências',
      offboarding: 'Desligamento',
    }
    const agent = this.agents.get(input.kind)
    if (person && !agent?.subjectFor && !(await this.mayAskFor(viewer, person.id)))
      throw new FlowError(
        'forbidden',
        'only the person, their leaders or the people team open a request for someone',
      )
    const subjectRef = agent?.subjectFor
      ? await agent.subjectFor(viewer, person?.id ?? null)
      : `web:${randomUUID()}`
    return this.start({
      kind: input.kind,
      subjectRef,
      personId: person?.id ?? null,
      title: person ? `${kindName[input.kind]} · ${person.name}` : kindName[input.kind],
      text,
      requestedBy: viewer.personId,
      source: input.source ?? 'web',
    })
  }

  private async mayAskFor(viewer: Viewer, personId: string): Promise<boolean> {
    return (
      isPeopleTeam(viewer) ||
      viewer.personId === personId ||
      (await this.deps.core.isLeaderOf(viewer.personId, personId))
    )
  }

  async importRequest(viewer: Viewer, input: ImportInput): Promise<FlowRequest> {
    if (!isPeopleTeam(viewer)) throw new FlowError('forbidden', 'only the people team imports requests')
    const chosen = (await this.deps.templates.publishedOfKind(input.kind)).find(
      ({ template }) => template.id === input.templateId,
    )
    if (!chosen) throw new FlowError('no_template', 'the template is not published for this kind')
    const definition = chosen.version.definition
    const known = new Set(definition.steps.map((step) => step.key))
    const unknown = input.steps.map((step) => step.key).filter((key) => !known.has(key))
    if (unknown.length) throw new FlowError('invalid_input', 'the template has no such steps', { unknown })
    if (input.personId && !(await this.deps.core.getPerson(input.personId)))
      throw new FlowError('not_found', 'person not found')
    const { request, created } = await this.deps.requests.create({
      kind: input.kind,
      subjectRef: `${IMPORT_PREFIX}${input.ref}`,
      personId: input.personId,
      title: input.title,
      requestText: input.text,
      requestedBy: viewer.personId,
      source: 'web',
      anchorDate: input.anchorDate,
    })
    if (!created) return request
    const items = new Map(input.steps.map((step) => [step.key, step]))
    const anchor = this.anchorOf(request, definition)
    await this.serial(request.id, async () => {
      const planned: PlannedStep[] = await Promise.all(
        definition.steps.map(async (step) => {
          const imported = importedStep(step, items.get(step.key), anchor, handoffActionKeys)
          return {
            ...imported,
            assigneeId: await this.assigneeOf(request, imported.definition.owner),
          }
        }),
      )
      await this.deps.requests.replaceSteps(request.id, planned)
      await this.deps.requests.update(request.id, {
        templateId: chosen.template.id,
        templateVersion: chosen.version.version,
        plan: {
          summary: 'Pedido importado já em andamento. Gente faz cada etapa à mão; a IA não age nele.',
          missing: [],
          skipped: planned
            .filter((step) => step.status === 'skipped')
            .map((step) => ({ key: step.definition.key, reason: step.note ?? '' })),
          templateReason: null,
        },
        status: 'running',
      })
    })
    await this.advance(request.id)
    return (await this.deps.requests.get(request.id)) as FlowRequest
  }

  private async lessons(kind: FlowKind, step: string, templateIds: readonly string[]): Promise<string[]> {
    const found = await this.deps.flows.listLessons({
      flow: kind,
      step,
      scopeRefs: [kindRef(kind), ...templateIds.map(templateRef)],
      limit: 20,
    })
    return found.map((lesson) => lesson.lesson)
  }

  private async describeSubject(request: FlowRequest): Promise<string> {
    const agent = this.agents.get(request.kind)
    if (agent?.subject) return agent.subject(request)
    if (!request.personId) return ''
    const { core } = this.deps
    const person = await core.getPerson(request.personId)
    if (!person) return ''
    const [positions, teams, leader] = await Promise.all([
      core.listPositions(),
      core.listTeams(),
      person.leaderId ? core.getPerson(person.leaderId) : undefined,
    ])
    return [
      `name ${person.name}`,
      `status ${person.status}`,
      person.positionId
        ? `position ${positions.find((p) => p.id === person.positionId)?.title ?? 'unknown'}`
        : '',
      person.teamId ? `team ${teams.find((t) => t.id === person.teamId)?.name ?? 'unknown'}` : '',
      leader ? `leader ${leader.name}` : '',
      person.startDate ? `start date ${person.startDate}` : '',
    ]
      .filter(Boolean)
      .join('; ')
  }

  private async choosePlan(request: FlowRequest, candidates: PlanCandidate[]): Promise<PlanChoice> {
    const first = candidates[0] as PlanCandidate
    try {
      return await writePlan(this.deps.gateway, this.deps.actions, {
        kind: request.kind,
        title: request.title,
        text: request.requestText,
        subject: await this.describeSubject(request),
        candidates,
        lessons: await this.lessons(
          request.kind,
          'plan',
          candidates.map((candidate) => candidate.id),
        ),
        subjectRef: requestRef(request.id),
      })
    } catch (error) {
      if (error instanceof ModelGatewayError && error.code === 'not_configured') {
        return wholePlan(first, `Plano do modelo ${first.name}, com todas as etapas.`)
      }
      console.error(`flow plan failed for ${request.id}`, shortError(error))
      return wholePlan(
        first,
        `A IA não conseguiu escrever o plano; ele segue o modelo ${first.name} inteiro.`,
      )
    }
  }

  private anchorOf(request: FlowRequest, definition: FlowDefinition): string | null {
    if (definition.anchor === 'request') return localDate(new Date(request.createdAt), this.timeZone)
    return request.anchorDate
  }

  private async assigneeOf(request: FlowRequest, owner: FlowOwner): Promise<string | null> {
    if (owner === 'person') return request.personId
    if (owner !== 'leader') return null
    if (!request.personId) return null
    return (await this.deps.core.getPerson(request.personId))?.leaderId ?? null
  }

  private async plannedSteps(
    request: FlowRequest,
    definition: FlowDefinition,
    plan: FlowPlan,
  ): Promise<PlannedStep[]> {
    const anchor = this.anchorOf(request, definition)
    const daysOff = await this.daysOff()
    const skipped = new Map(plan.skipped.map((skip) => [skip.key, skip.reason]))
    return Promise.all(
      definition.steps.map(async (step) => {
        const reason = skipped.get(step.key)
        return {
          definition: step,
          assigneeId: await this.assigneeOf(request, step.owner),
          status: reason ? ('skipped' as const) : ('pending' as const),
          note: reason ?? null,
          ...stepDates(step, anchor, daysOff),
        }
      }),
    )
  }

  private async plan(request: FlowRequest): Promise<FlowRequest> {
    const all = await this.deps.templates.publishedOfKind(request.kind)
    const suits = await this.agents.get(request.kind)?.suits?.(request)
    const suited = suits ? all.filter(({ version }) => suits(version.definition)) : all
    const published = suited.length > 0 ? suited : all
    if (published.length === 0) {
      return this.deps.requests.update(request.id, {
        status: 'failed',
        error: 'Nenhum modelo publicado para este tipo de pedido.',
        closed: true,
      })
    }
    const candidates = published.map(({ template, version }) => ({
      id: template.id,
      name: template.name,
      definition: version.definition,
    }))
    const choice = await this.choosePlan(request, candidates)
    const chosen = published.find(({ template }) => template.id === choice.templateId) ?? published[0]
    if (!chosen) throw new Error('no template chosen')
    const { templateId: _templateId, ...plan } = choice
    const definition = chosen.version.definition
    await this.deps.requests.replaceSteps(request.id, await this.plannedSteps(request, definition, plan))
    return this.deps.requests.update(request.id, {
      templateId: chosen.template.id,
      templateVersion: chosen.version.version,
      plan,
      status: this.planApproverOf(request, definition) ? 'awaiting_plan_approval' : 'running',
    })
  }

  private async definitionOf(request: FlowRequest): Promise<FlowDefinition> {
    if (!request.templateId || !request.templateVersion)
      throw new FlowError('invalid_state', 'the request has no plan')
    const version = await this.deps.templates.version(request.templateId, request.templateVersion)
    if (!version) throw new FlowError('invalid_state', 'the template version is gone')
    return version.definition
  }

  private async openCard(request: FlowRequest): Promise<void> {
    const { board } = this.deps
    if (!board || !request.templateId) return
    const definition = await this.definitionOf(request)
    if (!definition.board) return
    const steps = await this.deps.requests.steps(request.id)
    const description = [
      request.plan?.summary ?? '',
      '',
      ...steps.map(
        (step) =>
          `- ${step.definition.name} · ${ownerLabel[step.owner]}${step.approval ? ` · aprovação de ${ownerLabel[step.approval]}` : ''}${step.status === 'skipped' ? ' · fora do plano' : ''}`,
      ),
      ...(request.plan?.missing.length
        ? ['', 'Falta saber:', ...request.plan.missing.map((item) => `- ${item}`)]
        : []),
    ].join('\n')
    try {
      const card = await board.open({ board: definition.board, title: request.title, description })
      await this.deps.requests.update(request.id, { cardId: card.id })
    } catch (error) {
      console.error(`request board failed for ${request.id}`, shortError(error))
    }
  }

  private async noteCard(requestId: string, text: string): Promise<void> {
    const request = await this.deps.requests.get(requestId)
    if (!this.deps.board || !request?.cardId) return
    try {
      await this.deps.board.note(request.cardId, text)
    } catch (error) {
      console.error(`request board failed for ${requestId}`, shortError(error))
    }
  }

  private async closeCard(request: FlowRequest, resolution: 'resolved' | 'canceled'): Promise<void> {
    if (!this.deps.board || !request.cardId) return
    try {
      await this.deps.board.close(request.cardId, resolution)
    } catch (error) {
      console.error(`request board failed for ${request.id}`, shortError(error))
    }
  }

  private serial<T>(key: string, run: () => Promise<T>): Promise<T> {
    const previous = this.queues.get(key) ?? Promise.resolve()
    const next = previous.catch(() => undefined).then(run)
    this.queues.set(key, next)
    return next.finally(() => {
      if (this.queues.get(key) === next) this.queues.delete(key)
    })
  }

  advance(requestId: string): Promise<void> {
    return this.serial(requestId, () => this.advanceNow(requestId))
  }

  private async advanceNow(requestId: string): Promise<void> {
    for (let pass = 0; pass < 10; pass++) {
      await this.startReady(requestId)
      if (!(await this.wakeAfterFinish(requestId))) return
    }
  }

  private async wakeAfterFinish(requestId: string): Promise<boolean> {
    const request = await this.deps.requests.get(requestId)
    if (request?.status !== 'running') {
      this.finishedSeen.delete(requestId)
      return false
    }
    const steps = await this.deps.requests.steps(requestId)
    const finished = steps.filter((step) => finishedStep(step.status)).length
    const seen = this.finishedSeen.get(requestId)
    this.finishedSeen.set(requestId, finished)
    if (seen === undefined || finished <= seen) return false
    const now = this.now().getTime()
    const sleeping = steps.filter(
      (step) =>
        step.status === 'waiting' &&
        step.owner === 'agent' &&
        step.wakeAt !== null &&
        Date.parse(step.wakeAt) > now &&
        !(step.output as { sentAt?: unknown } | null)?.sentAt,
    )
    if (sleeping.length === 0) return false
    const definition = await this.definitionOf(request)
    for (const step of sleeping) await this.startStep(request, definition, step, ['waiting'])
    return true
  }

  private async startReady(requestId: string): Promise<void> {
    for (let round = 0; round < 100; round++) {
      const request = await this.deps.requests.get(requestId)
      if (request?.status !== 'running') return
      const steps = await this.deps.requests.steps(requestId)
      if (steps.every((step) => finishedStep(step.status))) {
        const done = await this.deps.requests.update(requestId, { status: 'done', closed: true })
        await this.noteCard(requestId, 'Pedido concluído.')
        await this.closeCard(done, 'resolved')
        return
      }
      const definition = await this.definitionOf(request)
      const anchorKnown = this.anchorOf(request, definition) !== null
      const today = this.today()
      const next = steps.find((step) => canStart(steps, step, today, anchorKnown))
      if (!next) return
      await this.startStep(request, definition, next, ['pending'])
    }
  }

  private async startStep(
    request: FlowRequest,
    definition: FlowDefinition,
    step: FlowStep,
    from: ('pending' | 'waiting')[],
  ): Promise<void> {
    const { requests } = this.deps
    const action = step.definition.action
      ? this.agents.get(request.kind)?.actions.find((candidate) => candidate.key === step.definition.action)
      : undefined
    if (!action) {
      if (step.owner === 'agent') {
        await requests.updateStep(step.id, {
          status: 'failed',
          note: 'A IA não sabe fazer esta etapa: a ação não existe mais.',
        })
        await this.noteCard(request.id, `A etapa ${step.definition.name} parou: a ação da IA não existe.`)
        return
      }
      await requests.updateStep(step.id, { status: 'waiting', note: `Com ${ownerLabel[step.owner]}` })
      return
    }
    const claimed = await requests.claimStep(step.id, from)
    if (!claimed) return
    const now = this.now()
    const context: ActionContext = {
      request,
      step: claimed,
      definition,
      lessons: await this.lessons(request.kind, step.key, request.templateId ? [request.templateId] : []),
      now,
      today: localDate(now, this.timeZone),
    }
    let result: ActionResult
    try {
      result = await action.run(context)
    } catch (error) {
      await this.deps.actions.record({
        agent: `flows:${request.kind}`,
        action: action.key,
        subjectRef: requestRef(request.id),
        input: { step: step.key, attempt: claimed.attempts },
        output: undefined,
        error: shortError(error),
      })
      await requests.updateStep(step.id, { status: 'failed', note: 'A IA não conseguiu fazer esta etapa.' })
      await this.noteCard(request.id, `A etapa ${step.definition.name} falhou e espera Gente tentar de novo.`)
      return
    }
    await this.deps.actions.record({
      agent: `flows:${request.kind}`,
      action: action.key,
      subjectRef: requestRef(request.id),
      input: { step: step.key, attempt: claimed.attempts },
      output: { status: result.status, note: result.note },
      error: null,
    })
    await this.applyResult(request, definition, claimed, result)
  }

  private async applyResult(
    request: FlowRequest,
    definition: FlowDefinition,
    step: FlowStep,
    result: Partial<ActionResult>,
  ): Promise<void> {
    const { requests } = this.deps
    if (result.personId || result.title) {
      await requests.update(request.id, {
        ...(result.personId ? { personId: result.personId } : {}),
        ...(result.title ? { title: result.title } : {}),
      })
    }
    if (result.anchorDate !== undefined) await this.setAnchor(request.id, definition, result.anchorDate)
    const patch = {
      ...(result.note !== undefined ? { note: result.note } : {}),
      ...(result.output !== undefined ? { output: result.output } : {}),
    }
    if (result.status === 'skipped') {
      await requests.updateStep(step.id, { ...patch, status: 'skipped', finished: true })
      return
    }
    if (result.status === 'waiting') {
      await requests.updateStep(step.id, {
        ...patch,
        status: 'waiting',
        wakeAt: result.wakeAt ? result.wakeAt.toISOString() : null,
      })
      return
    }
    if (result.status !== 'done') return
    if (step.owner !== 'agent') {
      await requests.updateStep(step.id, { ...patch, status: 'waiting' })
      return
    }
    if (step.approval) {
      await requests.updateStep(step.id, { ...patch, status: 'awaiting_approval' })
      await this.noteCard(
        request.id,
        `${step.definition.name}: pronto, espera a aprovação de ${ownerLabel[step.approval]}.`,
      )
      return
    }
    await requests.updateStep(step.id, { ...patch, status: 'done', feedback: null, finished: true })
    if (result.note) await this.noteCard(request.id, `${step.definition.name}: ${result.note}`)
  }

  private async setAnchor(requestId: string, definition: FlowDefinition, anchorDate: string | null) {
    await this.deps.requests.update(requestId, { anchorDate })
    if (definition.anchor === 'request') return
    const daysOff = await this.daysOff()
    for (const step of await this.deps.requests.steps(requestId)) {
      if (finishedStep(step.status)) continue
      await this.deps.requests.updateStep(step.id, stepDates(step.definition, anchorDate, daysOff))
    }
  }

  async refreshDueDates(): Promise<number> {
    const daysOff = await this.daysOff()
    let refreshed = 0
    for (const request of await this.deps.requests.listRunning()) {
      const anchor = this.anchorOf(request, await this.definitionOf(request))
      for (const step of await this.deps.requests.steps(request.id)) {
        if (finishedStep(step.status)) continue
        const dates = stepDates(step.definition, anchor, daysOff)
        if (dates.dueDate === step.dueDate) continue
        await this.deps.requests.updateStep(step.id, { dueDate: dates.dueDate })
        refreshed++
      }
    }
    return refreshed
  }

  private async daysOff(): Promise<ReadonlySet<string>> {
    return new Set((await this.deps.daysOff?.()) ?? [])
  }

  requestOf(requestId: string): Promise<FlowRequest | undefined> {
    return this.deps.requests.get(requestId)
  }

  stepsOf(requestId: string): Promise<FlowStep[]> {
    return this.deps.requests.steps(requestId)
  }

  ofPerson(kind: FlowKind, personId: string): Promise<FlowRequest[]> {
    return this.deps.requests.ofPerson(kind, personId)
  }

  stepsWithAction(kind: FlowKind, action: string, personIds: readonly string[]) {
    return this.deps.requests.stepsWithAction(kind, action, personIds)
  }

  openRequests(kind: FlowKind): Promise<FlowRequest[]> {
    return this.deps.requests.list({ kind, open: true })
  }

  async approvalsOf(requestId: string) {
    return this.deps.flows.listApprovals(requestRef(requestId))
  }

  hiddenFromLeaders(request: FlowRequest, steps: readonly FlowStep[]): boolean {
    return this.agents.get(request.kind)?.hiddenFromLeaders?.(request, steps) ?? false
  }

  planApproverOf(
    request: FlowRequest,
    definition: Pick<FlowDefinition, 'planApprover'> | null | undefined,
  ): FlowApprover | null {
    if (!definition) return null
    const chosen = definition.planApprover
    const agent = this.agents.get(request.kind)
    return agent?.planApprover ? agent.planApprover(request, chosen) : chosen
  }

  private canDecidePlan(
    viewer: Viewer,
    request: FlowRequest,
    definition: FlowDefinition | null | undefined,
    subject: RequestSubject,
  ): boolean {
    const approver = this.planApproverOf(request, definition)
    return approver !== null && canDecide(viewer, approver, subject)
  }

  async definitionOfRequest(request: FlowRequest): Promise<FlowDefinition | undefined> {
    if (!request.templateId || !request.templateVersion) return undefined
    return (await this.deps.templates.version(request.templateId, request.templateVersion))?.definition
  }

  async openOfPerson(kind: FlowKind, personId: string): Promise<FlowRequest[]> {
    return (await this.deps.requests.list({ kind, open: true })).filter(
      (request) => request.personId === personId,
    )
  }

  patchStep(
    requestId: string,
    stepKey: string,
    change: (
      step: FlowStep,
      request: FlowRequest,
    ) => Promise<StepNotePatch | undefined> | StepNotePatch | undefined,
  ): Promise<FlowStep | undefined> {
    return this.serial(requestId, async () => {
      const request = await this.deps.requests.get(requestId)
      const step = request
        ? (await this.deps.requests.steps(requestId)).find((candidate) => candidate.key === stepKey)
        : undefined
      if (!request || !step) return undefined
      const patch = await change(step, request)
      if (!patch) return step
      return this.deps.requests.updateStep(step.id, {
        ...(patch.note !== undefined ? { note: patch.note } : {}),
        ...(patch.output !== undefined ? { output: patch.output } : {}),
      })
    })
  }

  async wake(requestId: string, stepKey: string): Promise<void> {
    await this.serial(requestId, async () => {
      const request = await this.deps.requests.get(requestId)
      if (request?.status !== 'running') return
      const step = (await this.deps.requests.steps(requestId)).find((candidate) => candidate.key === stepKey)
      if (step?.status !== 'waiting' || step.owner !== 'agent') return
      await this.startStep(request, await this.definitionOf(request), step, ['waiting'])
    })
    await this.advance(requestId)
  }

  async tick(): Promise<void> {
    if (this.ticking) return
    this.ticking = true
    try {
      for (const step of await this.deps.requests.dueWaiting(this.now())) {
        await this.wake(step.requestId, step.key).catch((error) =>
          console.error(`flow wake failed for ${step.requestId}`, shortError(error)),
        )
      }
      for (const request of await this.deps.requests.listRunning()) {
        await this.advance(request.id).catch((error) =>
          console.error(`flow advance failed for ${request.id}`, shortError(error)),
        )
      }
    } finally {
      this.ticking = false
    }
  }

  async wakeStale(actions: ReadonlySet<string>): Promise<number> {
    let woken = 0
    for (const request of await this.deps.requests.listRunning()) {
      for (const step of await this.deps.requests.steps(request.id)) {
        if (step.status !== 'waiting' || step.owner !== 'agent' || step.wakeAt) continue
        if (!actions.has(step.definition.action ?? '')) continue
        const output = (step.output ?? {}) as { sentAt?: unknown }
        if (output.sentAt) continue
        await this.wake(request.id, step.key).catch((error) =>
          console.error(`flow wake failed for ${request.id}`, shortError(error)),
        )
        woken++
      }
    }
    return woken
  }

  async refreshPendingNotes(noteOf: (action: string | null) => string | null): Promise<number> {
    let refreshed = 0
    for (const request of await this.deps.requests.listRunning()) {
      for (const step of await this.deps.requests.steps(request.id)) {
        if (step.status !== 'awaiting_approval' || step.owner !== 'agent') continue
        const note = noteOf(step.definition.action)
        const output = (step.output ?? {}) as { sentAt?: unknown }
        if (!note || note === step.note || output.sentAt) continue
        await this.patchStep(request.id, step.key, () => ({ note }))
        refreshed++
      }
    }
    return refreshed
  }

  startTicker(intervalMs = 5 * 60 * 1000): void {
    if (this.ticker) return
    this.ticker = setInterval(() => {
      this.tick().catch((error) => console.error('flow tick failed', shortError(error)))
    }, intervalMs)
    this.ticker.unref()
  }

  stopTicker(): void {
    if (this.ticker) clearInterval(this.ticker)
    this.ticker = null
  }

  private subjectWith(
    request: FlowRequest,
    leaderChain: readonly string[],
    steps: readonly FlowStep[],
  ): RequestSubject {
    const agent = this.agents.get(request.kind)
    const above = request.requestedBy ? leaderChain.slice(leaderChain.indexOf(request.requestedBy) + 1) : []
    return {
      personId: request.personId,
      requestedBy: request.requestedBy,
      leaderChain,
      ...(agent?.leaderAboveRequester && above.length > 0 ? { approverChain: above } : {}),
      confidential: agent?.confidential ?? false,
      hiddenFromLeaders: this.hiddenFromLeaders(request, steps),
    }
  }

  private async requireRequest(viewer: Viewer, id: string) {
    const request = await this.deps.requests.get(id)
    if (!request) throw new FlowError('not_found', 'request not found')
    const [chain, steps] = await Promise.all([
      request.personId ? this.deps.core.chainAbove(request.personId) : [],
      this.deps.requests.steps(id),
    ])
    const subject = this.subjectWith(
      request,
      chain.map((person) => person.id),
      steps,
    )
    if (!canFollowRequest(viewer, subject, steps)) throw new FlowError('not_found', 'request not found')
    return { request, subject, steps }
  }

  private requireStep(steps: readonly FlowStep[], key: string): FlowStep {
    const step = steps.find((candidate) => candidate.key === key)
    if (!step) throw new FlowError('not_found', 'step not found')
    return step
  }

  private stepShownTo(viewer: Viewer, kind: FlowKind, subject: RequestSubject, step: FlowStep): StepView {
    const outputFor = this.agents.get(kind)?.outputFor
    return {
      ...step,
      feedback: readsPeopleNotes(viewer, subject) ? step.feedback : null,
      output: outputFor ? outputFor(viewer, step) : step.output,
      canAct: canDoStep(viewer, step.owner, subject, step.assigneeId),
      canDecide: step.approval ? canDecide(viewer, step.approval, subject) : false,
    }
  }

  async view(viewer: Viewer, id: string): Promise<RequestView> {
    const { request, subject, steps } = await this.requireRequest(viewer, id)
    const template = request.templateId ? await this.deps.templates.get(request.templateId) : undefined
    const definition = request.templateId ? await this.definitionOf(request) : undefined
    return {
      request: requestShownTo(viewer, request, subject),
      template:
        template && request.templateVersion
          ? { id: template.id, name: template.name, version: request.templateVersion }
          : null,
      steps: steps.map((step) => this.stepShownTo(viewer, request.kind, subject, step)),
      approvals: (await this.deps.flows.listApprovals(requestRef(id))).map((approval) =>
        readsPeopleNotes(viewer, subject) || approval.decidedBy === viewer.personId
          ? approval
          : { ...approval, reason: null },
      ),
      canDecidePlan: this.canDecidePlan(viewer, request, definition, subject),
    }
  }

  private async followed(viewer: Viewer, filter: { kind?: FlowKind; open?: boolean }) {
    const all = await this.deps.requests.list(filter)
    const [stepsOf, lines] = await Promise.all([
      this.deps.requests.stepsOf(all.map((request) => request.id)),
      this.deps.core.reportingLines(),
    ])
    return all.flatMap((request) => {
      const steps = stepsOf.get(request.id) ?? []
      const chain = request.personId ? chainAbove(request.personId, lines) : []
      const subject = this.subjectWith(request, chain, steps)
      if (!isPeopleTeam(viewer) && !canFollowRequest(viewer, subject, steps)) return []
      return [{ request: requestShownTo(viewer, request, subject), subject, steps }]
    })
  }

  async list(
    viewer: Viewer,
    filter: { kind?: FlowKind; open?: boolean },
  ): Promise<(FlowRequest & { waitingOn: FlowOwner[]; waitingSteps: WaitingStep[] })[]> {
    return (await this.followed(viewer, filter)).map(({ request, steps }) => {
      const waiting = request.closedAt === null ? waitingSteps(steps) : []
      return {
        ...request,
        waitingOn: [...new Set(waiting.map((step) => step.owner))],
        waitingSteps: waiting,
      }
    })
  }

  async openWithSteps(
    viewer: Viewer,
  ): Promise<(FlowRequest & { steps: StepView[]; canDecidePlan: boolean })[]> {
    const followed = await this.followed(viewer, { open: true })
    const planners = new Map<string, Promise<FlowDefinition | null>>()
    const plannerOf = (request: FlowRequest) => {
      const key = `${request.templateId}:${request.templateVersion}`
      if (!planners.has(key))
        planners.set(
          key,
          this.definitionOf(request).catch(() => null),
        )
      return planners.get(key) as Promise<FlowDefinition | null>
    }
    return Promise.all(
      followed.map(async ({ request, subject, steps }) => {
        const definition =
          request.status === 'awaiting_plan_approval' && request.templateId ? await plannerOf(request) : null
        return {
          ...request,
          steps: steps.map((step) => this.stepShownTo(viewer, request.kind, subject, step)),
          canDecidePlan: this.canDecidePlan(viewer, request, definition, subject),
        }
      }),
    )
  }

  async approvePlan(viewer: Viewer, id: string): Promise<FlowRequest> {
    const { request, subject } = await this.requireRequest(viewer, id)
    if (request.status !== 'awaiting_plan_approval')
      throw new FlowError('invalid_state', 'the plan is not waiting')
    const definition = await this.definitionOf(request)
    if (!this.canDecidePlan(viewer, request, definition, subject)) {
      throw new FlowError('forbidden', 'only the approver of the plan decides it')
    }
    await this.deps.flows.recordApproval({
      flow: request.kind,
      point: 'plan',
      subjectRef: requestRef(id),
      decision: 'approved',
      reason: null,
      decidedBy: viewer.personId,
    })
    await this.deps.requests.update(id, { status: 'running' })
    await this.noteCard(id, 'Plano aprovado.')
    await this.advance(id)
    return (await this.deps.requests.get(id)) as FlowRequest
  }

  async rejectPlan(viewer: Viewer, id: string, reason: string): Promise<FlowRequest> {
    const text = reason.trim()
    if (!text) throw new FlowError('invalid_input', 'a rejection needs a reason')
    const { request, subject } = await this.requireRequest(viewer, id)
    if (request.status !== 'awaiting_plan_approval')
      throw new FlowError('invalid_state', 'the plan is not waiting')
    const definition = await this.definitionOf(request)
    if (!this.canDecidePlan(viewer, request, definition, subject)) {
      throw new FlowError('forbidden', 'only the approver of the plan decides it')
    }
    await this.deps.flows.recordApproval({
      flow: request.kind,
      point: 'plan',
      subjectRef: requestRef(id),
      decision: 'rejected',
      reason: text,
      decidedBy: viewer.personId,
    })
    await this.deps.flows.addLesson({
      flow: request.kind,
      step: 'plan',
      scopeRef: templateRef(request.templateId as string),
      kind: 'rejection',
      lesson: `The plan for "${request.title}" was rejected: ${text}`,
      authorId: viewer.personId,
    })
    const replanned = await this.serial(id, () => this.plan(request))
    await this.noteCard(id, `Plano refeito depois da correção: ${text}`)
    if (replanned.status === 'running') await this.advance(id)
    return (await this.deps.requests.get(id)) as FlowRequest
  }

  async approveStep(viewer: Viewer, id: string, key: string): Promise<FlowRequest> {
    await this.serial(id, async () => {
      const { request, subject, steps } = await this.requireRequest(viewer, id)
      const step = this.requireStep(steps, key)
      if (step.status !== 'awaiting_approval' || !step.approval) {
        throw new FlowError('invalid_state', 'the step is not waiting for approval')
      }
      if (!canDecide(viewer, step.approval, subject)) throw new FlowError('forbidden', 'not the approver')
      const definition = await this.definitionOf(request)
      const action = this.agents.get(request.kind)?.actions.find((a) => a.key === step.definition.action)
      const now = this.now()
      const patch = action?.approved
        ? await action.approved({
            request,
            step,
            definition,
            lessons: [],
            now,
            today: localDate(now, this.timeZone),
            approverId: viewer.personId,
          })
        : undefined
      await this.deps.flows.recordApproval({
        flow: request.kind,
        point: key,
        subjectRef: requestRef(id),
        decision: 'approved',
        reason: null,
        decidedBy: viewer.personId,
      })
      if (patch) await this.applyResult(request, definition, step, { ...patch, status: undefined })
      const follows = patch?.status === 'waiting' && step.owner === 'agent'
      await this.deps.requests.updateStep(step.id, {
        status: follows ? 'waiting' : 'done',
        feedback: null,
        finished: !follows,
        ...(follows ? { approval: null, wakeAt: patch.wakeAt ? patch.wakeAt.toISOString() : null } : {}),
        ...(patch?.note !== undefined ? { note: patch.note } : {}),
        ...(patch?.output !== undefined ? { output: patch.output } : {}),
      })
      await this.noteCard(id, `${step.definition.name}: aprovado.`)
    })
    await this.advance(id)
    return (await this.deps.requests.get(id)) as FlowRequest
  }

  async rejectStep(viewer: Viewer, id: string, key: string, reason: string): Promise<FlowRequest> {
    const text = reason.trim()
    if (!text) throw new FlowError('invalid_input', 'a rejection needs a reason')
    await this.serial(id, async () => {
      const { request, subject, steps } = await this.requireRequest(viewer, id)
      const step = this.requireStep(steps, key)
      if (step.status !== 'awaiting_approval' || !step.approval) {
        throw new FlowError('invalid_state', 'the step is not waiting for approval')
      }
      if (!canDecide(viewer, step.approval, subject)) throw new FlowError('forbidden', 'not the approver')
      await this.deps.flows.recordApproval({
        flow: request.kind,
        point: key,
        subjectRef: requestRef(id),
        decision: 'rejected',
        reason: text,
        decidedBy: viewer.personId,
      })
      await this.deps.flows.addLesson({
        flow: request.kind,
        step: key,
        scopeRef: templateRef(request.templateId as string),
        kind: 'rejection',
        lesson: text,
        authorId: viewer.personId,
      })
      const action = this.agents.get(request.kind)?.actions.find((a) => a.key === step.definition.action)
      const redone =
        steps.find(
          (candidate) =>
            action?.returnsTo !== undefined &&
            candidate.position < step.position &&
            candidate.definition.action === action.returnsTo,
        ) ?? step
      await this.deps.requests.updateStep(redone.id, {
        status: 'pending',
        feedback: text,
        note: 'Refazendo com a correção.',
        finished: false,
      })
      if (redone !== step)
        await this.deps.requests.updateStep(step.id, {
          status: 'pending',
          note: `Espera ${redone.definition.name} de novo.`,
          finished: false,
        })
      await this.noteCard(id, `${step.definition.name}: devolvido para a IA refazer.`)
    })
    await this.advance(id)
    return (await this.deps.requests.get(id)) as FlowRequest
  }

  async completeStep(
    viewer: Viewer,
    id: string,
    key: string,
    note: string | null,
    options: { confirmed?: boolean } = {},
  ): Promise<FlowRequest> {
    await this.serial(id, async () => {
      const { request, subject, steps } = await this.requireRequest(viewer, id)
      const step = this.requireStep(steps, key)
      if (step.status !== 'waiting')
        throw new FlowError('invalid_state', 'the step is not waiting for a person')
      if (step.owner === 'agent') {
        if (!isPeopleTeam(viewer))
          throw new FlowError('forbidden', 'only the people team finishes an agent step')
        await this.deps.flows.addLesson({
          flow: request.kind,
          step: key,
          scopeRef: templateRef(request.templateId as string),
          kind: 'correction',
          lesson: `A person finished this step by hand${note ? `: ${note}` : '.'}`,
          authorId: viewer.personId,
        })
      } else if (!canDoStep(viewer, step.owner, subject, step.assigneeId)) {
        throw new FlowError('forbidden', 'not the owner of the step')
      }
      if (!this.finishedSeen.has(id))
        this.finishedSeen.set(id, steps.filter((item) => finishedStep(item.status)).length)
      const awaiting = step.owner !== 'agent' && step.approval !== null
      const action = this.agents.get(request.kind)?.actions.find((a) => a.key === step.definition.action)
      if (action?.needsConfirmation && !options.confirmed)
        throw new FlowError('invalid_input', 'this step needs an explicit confirmation')
      const now = this.now()
      const patch =
        !awaiting && action?.completed
          ? await action.completed({
              request,
              step,
              definition: await this.definitionOf(request),
              lessons: [],
              now,
              today: localDate(now, this.timeZone),
              completedBy: viewer.personId,
            })
          : undefined
      await this.deps.requests.updateStep(step.id, {
        status: awaiting ? 'awaiting_approval' : 'done',
        note: note?.trim() || (patch?.note ?? step.note),
        ...(patch?.output !== undefined ? { output: patch.output } : {}),
        finished: !awaiting,
      })
      await this.noteCard(id, `${step.definition.name}: feito${note ? ` (${note.trim()})` : ''}.`)
    })
    await this.advance(id)
    return (await this.deps.requests.get(id)) as FlowRequest
  }

  async skipStep(viewer: Viewer, id: string, key: string, reason: string): Promise<FlowRequest> {
    const text = reason.trim()
    if (!text) throw new FlowError('invalid_input', 'skipping needs a reason')
    if (!isPeopleTeam(viewer)) throw new FlowError('forbidden', 'only the people team skips a step')
    await this.serial(id, async () => {
      const { request, steps } = await this.requireRequest(viewer, id)
      const step = this.requireStep(steps, key)
      if (finishedStep(step.status) || step.status === 'running') {
        throw new FlowError('invalid_state', 'the step cannot be skipped now')
      }
      await this.deps.flows.addLesson({
        flow: request.kind,
        step: 'plan',
        scopeRef: templateRef(request.templateId as string),
        kind: 'correction',
        lesson: `In "${request.title}", a person left the step "${step.definition.name}" (${key}) out of the plan: ${text}`,
        authorId: viewer.personId,
      })
      await this.deps.requests.updateStep(step.id, { status: 'skipped', note: text, finished: true })
      await this.noteCard(id, `${step.definition.name}: fora do plano (${text}).`)
    })
    await this.advance(id)
    return (await this.deps.requests.get(id)) as FlowRequest
  }

  async retryStep(viewer: Viewer, id: string, key: string): Promise<FlowRequest> {
    if (!isPeopleTeam(viewer)) throw new FlowError('forbidden', 'only the people team retries a step')
    await this.serial(id, async () => {
      const { steps } = await this.requireRequest(viewer, id)
      const step = this.requireStep(steps, key)
      if (step.status !== 'failed' && step.status !== 'waiting') {
        throw new FlowError('invalid_state', 'only a failed or waiting step is retried')
      }
      await this.deps.requests.updateStep(step.id, {
        status: 'pending',
        note: 'Tentando de novo.',
        wakeAt: null,
      })
    })
    await this.advance(id)
    return (await this.deps.requests.get(id)) as FlowRequest
  }

  async cancel(viewer: Viewer, id: string, reason: string): Promise<FlowRequest> {
    const text = reason.trim()
    if (!text) throw new FlowError('invalid_input', 'cancelling needs a reason')
    const { request } = await this.requireRequest(viewer, id)
    if (!isPeopleTeam(viewer) && request.requestedBy !== viewer.personId) {
      throw new FlowError('forbidden', 'only the people team or the requester cancels')
    }
    if (request.closedAt) throw new FlowError('invalid_state', 'the request is closed')
    const requesterCancels = this.agents.get(request.kind)?.requesterCancels?.(request) ?? true
    if (!isPeopleTeam(viewer) && !requesterCancels)
      throw new FlowError('invalid_state', 'the people team already took this request')
    const cancelled = await this.serial(id, () =>
      this.deps.requests.update(id, { status: 'cancelled', error: text, closed: true }),
    )
    await this.noteCard(id, `Pedido cancelado: ${text}`)
    await this.closeCard(cancelled, 'canceled')
    await this.agents
      .get(cancelled.kind)
      ?.cancelled?.(cancelled)
      .catch((error: unknown) => console.error(`flow cancel hook failed for ${id}`, shortError(error)))
    return cancelled
  }

  private requireManager(viewer: Viewer): void {
    if (!canManageTemplates(viewer))
      throw new FlowError('forbidden', 'only the people team manages flow templates')
  }

  async requireTemplate(viewer: Viewer, id: string): Promise<FlowTemplate> {
    this.requireManager(viewer)
    const template = await this.deps.templates.get(id)
    if (!template || template.archivedAt) throw new FlowError('not_found', 'template not found')
    return template
  }

  validateActions(kind: FlowKind, definition: FlowDefinition): void {
    const known = new Set(this.actionsOf(kind).map((action) => action.key))
    const unknown = definition.steps.flatMap((step) =>
      step.action && !known.has(step.action) ? [step.action] : [],
    )
    if (unknown.length)
      throw new FlowError('unknown_action', 'the agent of this kind does not run these actions', unknown)
  }

  async createTemplate(
    viewer: Viewer,
    input: { kind: FlowKind; name: string; from: string | null },
  ): Promise<FlowTemplate> {
    this.requireManager(viewer)
    const name = input.name.trim()
    if (!name) throw new FlowError('invalid_input', 'the template needs a name')
    const source = input.from ? await this.requireTemplate(viewer, input.from) : undefined
    if (source && source.kind !== input.kind)
      throw new FlowError('invalid_input', 'copy a template of the same kind')
    const starter = this.agents.get(input.kind)?.starters?.[0]?.definition
    const definition = source?.versions[0]?.definition ?? starter ?? blankDefinition()
    return this.deps.templates.create({ kind: input.kind, name, definition, createdBy: viewer.personId })
  }

  async saveDraft(viewer: Viewer, id: string, input: unknown) {
    const template = await this.requireTemplate(viewer, id)
    const parsed = flowDefinitionSchema.safeParse(input)
    if (!parsed.success)
      throw new FlowError('invalid_input', 'the definition is not valid', parsed.error.issues)
    const before = template.versions[0]?.definition.documents ?? []
    const documents = signDocuments(before, parsed.data.documents, {
      by: viewer.personId,
      at: this.now().toISOString(),
    })
    return this.deps.templates.saveDraft(id, { ...parsed.data, documents }, viewer.personId)
  }

  async templatePage(viewer: Viewer, id: string) {
    const template = await this.requireTemplate(viewer, id)
    const ids = new Set(
      template.versions.flatMap(({ definition }) =>
        definition.documents.flatMap((document) => (document.changed ? [document.changed.by] : [])),
      ),
    )
    const people = await Promise.all([...ids].map((personId) => this.deps.core.getPerson(personId)))
    return {
      ...template,
      editors: Object.fromEntries(
        people.flatMap((person) => (person ? [[person.id, person.preferredName ?? person.name]] : [])),
      ),
    }
  }

  async publish(viewer: Viewer, id: string) {
    const template = await this.requireTemplate(viewer, id)
    const draft = draftOf(template)
    if (!draft) throw new FlowError('invalid_state', 'there is no draft to publish')
    this.validateActions(template.kind, draft.definition)
    return this.deps.templates.publish(id, viewer.personId)
  }

  async archive(viewer: Viewer, id: string): Promise<void> {
    await this.requireTemplate(viewer, id)
    const active =
      (await this.deps.templates.list()).find((summary) => summary.id === id)?.activeRequests ?? 0
    if (active > 0) throw new FlowError('invalid_state', 'the template still has open requests')
    await this.deps.templates.archive(id)
  }

  async testDraft(viewer: Viewer, id: string, limit: number): Promise<DraftTest[]> {
    const template = await this.requireTemplate(viewer, id)
    const version = draftOf(template) ?? publishedOf(template)
    if (!version) throw new FlowError('invalid_state', 'the template has no version')
    const candidate = { id: template.id, name: template.name, definition: version.definition }
    const recent = (await this.deps.requests.list({ kind: template.kind, limit: 50 }))
      .filter((request) => request.templateId !== null)
      .slice(0, limit)
    const lessons = await this.lessons(template.kind, 'plan', [template.id])
    const tests: DraftTest[] = []
    const daysOff = await this.daysOff()
    for (const request of recent) {
      let choice: PlanChoice
      try {
        choice = await writePlan(this.deps.gateway, this.deps.actions, {
          kind: template.kind,
          title: request.title,
          text: request.requestText,
          subject: await this.describeSubject(request),
          candidates: [candidate],
          lessons,
          subjectRef: templateRef(template.id),
        })
      } catch (error) {
        if (error instanceof ModelGatewayError && error.code === 'not_configured') {
          throw new FlowError('agents_off', 'the agents are off')
        }
        throw error
      }
      const { templateId: _templateId, ...plan } = choice
      const skipped = new Set(plan.skipped.map((skip) => skip.key))
      const anchor = this.anchorOf(request, version.definition)
      tests.push({
        requestId: request.id,
        title: request.title,
        plan,
        steps: version.definition.steps.map((step) => ({
          key: step.key,
          name: step.name,
          owner: step.owner,
          approval: step.approval,
          dueDate: stepDates(step, anchor, daysOff).dueDate,
          skipped: skipped.has(step.key),
        })),
      })
    }
    return tests
  }

  async suggestions(viewer: Viewer, id: string): Promise<{ text: string; definition: FlowDefinition }[]> {
    const template = await this.requireTemplate(viewer, id)
    const published = publishedOf(template)
    const current = draftOf(template) ?? published
    if (!current) return []
    const since = published?.publishedAt ?? template.createdAt
    const lessons = await this.deps.flows.listLessonsOfScopes({
      flow: template.kind,
      scopeRefs: [templateRef(id), kindRef(template.kind)],
      limit: 60,
    })
    const corrections = lessons
      .filter((lesson) => lesson.step !== 'template' && lesson.createdAt > since)
      .map((lesson) => `${lesson.step}: ${lesson.lesson}`)
    if (corrections.length === 0) return []
    const dismissed = lessons.filter((lesson) => lesson.step === 'template').map((lesson) => lesson.lesson)
    let proposals: { text: string; definition: unknown }[]
    try {
      proposals = await suggestChanges(this.deps.gateway, this.deps.actions, {
        templateId: id,
        name: template.name,
        definition: current.definition,
        corrections,
        dismissed,
      })
    } catch (error) {
      if (error instanceof ModelGatewayError && error.code === 'not_configured') {
        throw new FlowError('agents_off', 'the agents are off')
      }
      throw error
    }
    const known = new Set(this.actionsOf(template.kind).map((action) => action.key))
    return proposals.flatMap((proposal) => {
      const parsed = flowDefinitionSchema.safeParse(proposal.definition)
      if (!parsed.success) return []
      if (parsed.data.steps.some((step) => step.action && !known.has(step.action))) return []
      return [{ text: proposal.text, definition: parsed.data }]
    })
  }

  async dismissSuggestion(viewer: Viewer, id: string, text: string): Promise<void> {
    const template = await this.requireTemplate(viewer, id)
    const lesson = text.trim()
    if (!lesson) throw new FlowError('invalid_input', 'say which proposal was dismissed')
    await this.deps.flows.addLesson({
      flow: template.kind,
      step: 'template',
      scopeRef: templateRef(id),
      kind: 'instruction',
      lesson,
      authorId: viewer.personId,
    })
  }
}

export function blankDefinition(): FlowDefinition {
  return {
    startsWith: 'request',
    anchor: 'request',
    planApprover: 'people_team',
    board: null,
    documents: [],
    steps: [
      {
        key: 'plan',
        name: 'Plano',
        detail: null,
        day: 0,
        until: true,
        owner: 'people_team',
        action: null,
        prepares: null,
        approval: null,
        collects: [],
        meetings: [],
      },
    ],
  }
}
