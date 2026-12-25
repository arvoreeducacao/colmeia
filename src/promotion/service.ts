import { createHash } from 'node:crypto'
import { type AgentActionLog, runAgentStep } from '../agents/actions.js'
import type { ModelGateway } from '../agents/gateway.js'
import { FieldReadDenied } from '../core/fields.js'
import { isSelectable, positionLabel, positionWithSeniority } from '../core/positions.js'
import type { CoreStore } from '../core/store.js'
import type { Person, Viewer } from '../core/types.js'
import {
  type ActionContext,
  type ActionResult,
  type FlowEngine,
  FlowError,
  type KindAgent,
  requestRef,
} from '../flows/engine.js'
import type { FlowRequest, FlowStep } from '../flows/model.js'
import { isPeopleTeam } from '../flows/policy.js'
import { recordSalary } from '../profile/pay.js'
import type { SlackDirect } from '../slack/web-api.js'
import {
  applyOutputSchema,
  changes,
  describePlace,
  firstOfNextMonth,
  type Names,
  type PayView,
  type PersonRef,
  type Place,
  PROMOTION_PREFIX,
  type PromotionDetails,
  type ProposalOutput,
  type ProposalPatch,
  parseSalary,
  placeAfter,
  placeNames,
  placeOf,
  proposalNote,
  proposalOutputSchema,
  salaryText,
  shortDate,
  withoutPay,
} from './model.js'
import { type ProposalReading, proposalPrompt, proposalReadingSchema, proposalSystem } from './prompts.js'
import { promotionStarters } from './starters.js'

export type PromotionDeps = {
  engine: FlowEngine
  core: CoreStore
  gateway: ModelGateway
  actions: AgentActionLog
  direct?: SlackDirect
}

export type PromotionErrorCode = 'not_found' | 'forbidden' | 'invalid_state' | 'invalid_input'

export class PromotionError extends Error {
  constructor(
    readonly code: PromotionErrorCode,
    message: string,
  ) {
    super(message)
    this.name = 'PromotionError'
  }
}

const AGENT = 'promotion'
const PURPOSE = 'promotion'
const NOBODY: Viewer = { personId: '00000000-0000-0000-0000-000000000000', roles: ['employee'] }
const HISTORY_TYPES = new Set([
  'hired',
  'position_changed',
  'team_changed',
  'leader_changed',
  'track_completed',
])
const HISTORY_LINES = 8

const byAction = (steps: readonly FlowStep[], action: string) =>
  steps.find((step) => step.definition.action === action)
const displayName = (person: Pick<Person, 'name' | 'preferredName'>) => person.preferredName ?? person.name
const refOf = (person: Person | undefined): PersonRef | null =>
  person ? { id: person.id, name: displayName(person) } : null

function eventId(seed: string): string {
  const hex = createHash('sha256').update(seed).digest('hex')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`
}

export class PromotionService {
  constructor(private readonly deps: PromotionDeps) {}

  agent(): KindAgent {
    return {
      kind: 'position_change',
      starters: promotionStarters,
      confidential: true,
      leaderAboveRequester: true,
      subject: (request) => this.describe(request),
      subjectFor: (viewer, personId) => this.subjectFor(viewer, personId),
      actions: [
        {
          key: 'draft_change',
          name: 'Montar a proposta',
          run: (ctx) => this.draftChange(ctx),
          approved: (ctx) => this.approveChange(ctx),
        },
        {
          key: 'ask_leadership',
          name: 'Pedir a aprovação da liderança',
          returnsTo: 'draft_change',
          run: (ctx) => this.askLeadership(ctx),
          approved: (ctx) => this.leadershipApproved(ctx),
        },
        { key: 'apply_change', name: 'Aplicar a mudança', run: (ctx) => this.applyChange(ctx) },
        { key: 'tell_people', name: 'Avisar as pessoas', run: (ctx) => this.tellPeople(ctx) },
        {
          key: 'ask_pay',
          name: 'Pedir o salário novo ao DP',
          run: (ctx) => this.askPay(ctx),
          approved: (ctx) => this.payApproved(ctx),
        },
      ],
    }
  }

  async subjectFor(viewer: Viewer, personId: string | null): Promise<string> {
    if (!personId) throw new FlowError('invalid_input', 'a position change names the person')
    const person = await this.deps.core.getPerson(personId)
    if (!person || person.status === 'offboarded') throw new FlowError('not_found', 'person not found')
    const allowed =
      viewer.roles.includes('people_team') || (await this.deps.core.isLeaderOf(viewer.personId, personId))
    if (!allowed) {
      throw new FlowError('forbidden', 'only the leaders of the person or the people team ask for a change')
    }
    return `${PROMOTION_PREFIX}${personId}`
  }

  async names(): Promise<Names> {
    const [positions, seniorities, teams, people] = await Promise.all([
      this.deps.core.listPositions(),
      this.deps.core.listSeniorities(),
      this.deps.core.listTeams(),
      this.deps.core.listPeople(),
    ])
    return { positions, seniorities, teams, people }
  }

  private async describe(request: FlowRequest): Promise<string> {
    if (!request.personId) return ''
    const person = await this.deps.core.getPerson(request.personId)
    if (!person) return ''
    const names = await this.names()
    const position = names.positions.find((item) => item.id === person.positionId)
    const team = names.teams.find((item) => item.id === person.teamId)
    return [
      `status ${person.status}`,
      position ? `position ${positionWithSeniority(person, position)}` : '',
      team ? `team ${team.name}` : '',
      person.startDate ? `start date ${person.startDate}` : '',
    ]
      .filter(Boolean)
      .join('; ')
  }

  private async requirePerson(request: FlowRequest): Promise<Person> {
    if (!request.personId) throw new Error('the position change has no person')
    const person = await this.deps.core.getPerson(request.personId)
    if (!person) throw new Error('the person of the position change is gone')
    return person
  }

  private async proposalOf(
    requestId: string,
  ): Promise<{ step: FlowStep; output: ProposalOutput } | undefined> {
    const step = byAction(await this.deps.engine.stepsOf(requestId), 'draft_change')
    const parsed = step ? proposalOutputSchema.safeParse(step.output) : undefined
    return step && parsed?.success ? { step, output: parsed.data } : undefined
  }

  private async approvedProposal(requestId: string): Promise<ProposalOutput> {
    const proposal = await this.proposalOf(requestId)
    if (proposal?.step.status !== 'done') throw new Error('the proposal is not approved yet')
    return proposal.output
  }

  private async history(personId: string): Promise<{ date: string; text: string }[]> {
    return (await this.deps.core.listEvents(NOBODY, personId))
      .filter((event) => event.tier === 'general' && HISTORY_TYPES.has(event.type))
      .slice(0, HISTORY_LINES)
      .map((event) => ({ date: event.occurredAt.slice(0, 10), text: event.summary }))
  }

  private async readProposal(
    ctx: ActionContext,
    person: Person,
    names: Names,
    history: readonly { date: string; text: string }[],
    before: ProposalOutput | null,
  ): Promise<{ reading: ProposalReading | null }> {
    const leaders = names.people.filter((item) => item.status !== 'offboarded' && item.id !== person.id)
    try {
      const reading = await runAgentStep(this.deps.gateway, this.deps.actions, {
        agent: AGENT,
        action: 'draft_change',
        subjectRef: requestRef(ctx.request.id),
        recordedInput: { feedback: ctx.step.feedback !== null, lessons: ctx.lessons.length },
        recordedOutput: (answer) => ({
          positionId: answer.positionId,
          seniorityId: answer.seniorityId,
          teamId: answer.teamId,
          leaderId: answer.leaderId,
          effectiveDate: answer.effectiveDate,
          payChange: answer.payChange,
        }),
        call: {
          feature: 'promotion_proposal',
          system: proposalSystem,
          prompt: proposalPrompt({
            today: ctx.today,
            text: ctx.request.requestText,
            current: describePlace(placeOf(person), names),
            history: history.map((line) => `${line.date}: ${line.text}`),
            positions: names.positions
              .filter(isSelectable)
              .map(
                (item) => `- ${item.id}: ${item.title}${item.level ? ` (${item.level})` : ''}, ${item.track}`,
              ),
            seniorities: names.seniorities
              .filter((item) => !item.archived)
              .map((item) => `- ${item.id}: ${item.name}`),
            teams: names.teams.map((item) => `- ${item.id}: ${item.name}`),
            people: leaders.map((item) => `- ${item.id}: ${item.name}`),
            before: before
              ? `${describePlace(placeAfter(before.from, before), names)}; date ${before.effectiveDate}; pay ${before.payChange ? 'changes' : 'does not change'}`
              : null,
            feedback: ctx.step.feedback,
            lessons: ctx.lessons,
          }),
          schema: proposalReadingSchema,
          effort: 'low',
        },
      })
      return { reading }
    } catch {
      return { reading: null }
    }
  }

  private async validLeader(person: Person, leaderId: string | null, names: Names): Promise<boolean> {
    if (!leaderId || leaderId === person.id) return false
    const leader = names.people.find((item) => item.id === leaderId)
    if (!leader || leader.status === 'offboarded') return false
    return !(await this.deps.core.isLeaderOf(person.id, leaderId))
  }

  private canUsePosition(names: Names, id: string, current: string | null): boolean {
    return id === current || names.positions.some((item) => item.id === id && isSelectable(item))
  }

  private canUseSeniority(names: Names, id: string, current: string | null | undefined): boolean {
    return id === current || names.seniorities.some((item) => item.id === id && !item.archived)
  }

  private async draftChange(ctx: ActionContext): Promise<ActionResult> {
    const person = await this.requirePerson(ctx.request)
    const names = await this.names()
    const history = await this.history(person.id)
    const earlier = proposalOutputSchema.safeParse(ctx.step.output)
    const before = earlier.success ? earlier.data : null
    const { reading } = await this.readProposal(ctx, person, names, history, before)
    const from = placeOf(person)
    const base = before ? placeAfter(from, before) : from
    const warnings: string[] = []
    const positionId = reading?.positionId ?? null
    const seniorityId = reading?.seniorityId ?? null
    const teamId = reading?.teamId ?? null
    const leaderId = reading?.leaderId ?? null
    const to: Place = {
      positionId:
        positionId && this.canUsePosition(names, positionId, from.positionId) ? positionId : base.positionId,
      seniorityId:
        seniorityId && this.canUseSeniority(names, seniorityId, from.seniorityId)
          ? seniorityId
          : base.seniorityId,
      teamId: teamId && names.teams.some((item) => item.id === teamId) ? teamId : base.teamId,
      leaderId: (await this.validLeader(person, leaderId, names)) ? leaderId : base.leaderId,
    }
    if (!reading)
      warnings.push(
        'A IA não conseguiu ler o pedido: confira cargo, time, liderança e data antes de aprovar.',
      )
    if (reading && leaderId && to.leaderId !== leaderId)
      warnings.push('A liderança pedida criaria um ciclo ou não está ativa: ficou a que estava.')
    const stillAhead = (date: string | null | undefined) => (date && date >= ctx.today ? date : null)
    const effectiveDate =
      stillAhead(reading?.effectiveDate) ?? stillAhead(before?.effectiveDate) ?? firstOfNextMonth(ctx.today)
    if (reading && !reading.effectiveDate && !before)
      warnings.push('O pedido não diz a data: proposta para o dia 1º do mês que vem.')
    const output: ProposalOutput = {
      from,
      to,
      effectiveDate,
      payChange: reading?.payChange ?? before?.payChange ?? false,
      summary: reading
        ? withoutPay(reading.summary)
        : (before?.summary ?? 'Sem resumo: a IA não leu o pedido.'),
      history,
      approvedBy: null,
    }
    if (changes(from, to, names).length === 0 && !output.payChange)
      warnings.push('A proposta não muda cargo, time, liderança nem salário: confira.')
    return { status: 'done', note: [`${proposalNote(output, names)}.`, ...warnings].join(' '), output }
  }

  private async approveChange(ctx: ActionContext & { approverId: string }): Promise<Partial<ActionResult>> {
    const parsed = proposalOutputSchema.safeParse(ctx.step.output)
    if (!parsed.success) throw new FlowError('invalid_state', 'the proposal is missing')
    const output: ProposalOutput = { ...parsed.data, approvedBy: ctx.approverId }
    return {
      output,
      anchorDate: output.effectiveDate,
      note: `${proposalNote(output, await this.names())}. Aprovada por Gente.`,
    }
  }

  private async askLeadership(ctx: ActionContext): Promise<ActionResult> {
    const proposal = await this.approvedProposal(ctx.request.id)
    return {
      status: 'done',
      note: `${proposalNote(proposal, await this.names())}. Gente aprovou; falta a liderança.`,
      output: { effectiveDate: proposal.effectiveDate },
    }
  }

  private async leadershipApproved(
    ctx: ActionContext & { approverId: string },
  ): Promise<Partial<ActionResult>> {
    if (ctx.request.personId) {
      const { chain, approvers } = await this.leadershipOf(ctx.request.personId, ctx.request.requestedBy)
      const isIn = (people: readonly Person[]) => people.some((person) => person.id === ctx.approverId)
      if (isIn(chain) && !isIn(approvers)) {
        throw new FlowError('forbidden', 'the leadership above the requester approves')
      }
    }
    return { note: 'A liderança aprovou.' }
  }

  private async leadershipOf(
    personId: string,
    requestedBy: string | null,
  ): Promise<{ chain: Person[]; approvers: Person[]; next: Person | undefined }> {
    const chain = await this.deps.core.chainAbove(personId)
    const asked = chain.findIndex((leader) => leader.id === requestedBy)
    const above = chain.slice(asked + 1)
    return { chain, approvers: above.length > 0 ? above : chain, next: above[0] ?? chain[asked] }
  }

  private async applyChange(ctx: ActionContext): Promise<ActionResult> {
    const { core } = this.deps
    const proposal = await this.approvedProposal(ctx.request.id)
    const person = await this.requirePerson(ctx.request)
    if (person.status === 'offboarded') {
      return { status: 'skipped', note: 'A pessoa saiu da empresa antes do dia: nada foi mudado.' }
    }
    const names = await this.names()
    const place = placeAfter(placeOf(person), proposal)
    const moved = changes(placeOf(person), place, names)
    if (moved.length > 0) await core.upsertPerson({ ...person, ...place })
    const at = ctx.now.toISOString()
    const ref = requestRef(ctx.request.id)
    const position = names.positions.find((item) => item.id === place.positionId)
    const seniority = names.seniorities.find((item) => item.id === place.seniorityId)?.name
    const team = names.teams.find((item) => item.id === place.teamId)
    const leader = names.people.find((item) => item.id === place.leaderId)
    const positionMoved = moved.some((line) => line.key === 'positionId')
    for (const line of moved) {
      if (line.key === 'seniorityId' && positionMoved) continue
      const [type, summary] =
        line.key === 'positionId'
          ? ([
              'position_changed',
              position
                ? [
                    `Cargo: ${position.title}`,
                    (seniority ?? position.level) ? `Senioridade: ${seniority ?? position.level}` : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')
                : 'Sem cargo',
            ] as const)
          : line.key === 'seniorityId'
            ? (['position_changed', seniority ? `Senioridade: ${seniority}` : 'Sem senioridade'] as const)
            : line.key === 'teamId'
              ? (['team_changed', team ? `Passou para o time ${team.name}` : 'Saiu do time'] as const)
              : ([
                  'leader_changed',
                  leader ? `Passou para a liderança de ${displayName(leader)}` : 'Sem liderança',
                ] as const)
      await core.appendEvent({
        id: eventId(`${type}:${ctx.request.id}`),
        personId: person.id,
        type,
        occurredAt: at,
        source: AGENT,
        tier: 'general',
        summary,
        ref,
      })
    }
    return {
      status: 'done',
      note: moved.length
        ? `Mudança aplicada em ${shortDate(ctx.today)}. O organograma e o pacote de acessos seguem o cargo novo.`
        : 'Cargo, time e liderança já estavam como na proposta.',
      output: applyOutputSchema.parse({ appliedOn: ctx.today, changed: moved.map((line) => line.key) }),
    }
  }

  private async tellPeople(ctx: ActionContext): Promise<ActionResult> {
    const { direct, core } = this.deps
    if (!direct)
      return { status: 'done', note: 'Sem Slack configurado: avise a pessoa e as lideranças à mão.' }
    const proposal = await this.approvedProposal(ctx.request.id)
    const person = await this.requirePerson(ctx.request)
    const names = await this.names()
    const moved = changes(proposal.from, proposal.to, names)
    const position = names.positions.find((item) => item.id === proposal.to.positionId)
    const team = names.teams.find((item) => item.id === proposal.to.teamId)
    const seniority = names.seniorities.find((item) => item.id === proposal.to.seniorityId)?.name
    const newLeader = proposal.to.leaderId ? await core.getPerson(proposal.to.leaderId) : undefined
    const oldLeader =
      proposal.from.leaderId && proposal.from.leaderId !== proposal.to.leaderId
        ? await core.getPerson(proposal.from.leaderId)
        : undefined
    const place = [
      position
        ? `cargo ${positionLabel({ title: position.title, level: seniority ?? position.level })}`
        : null,
      team ? `time ${team.name}` : null,
      newLeader ? `liderança de ${displayName(newLeader)}` : null,
    ]
      .filter(Boolean)
      .join(', ')
    const messages: { to: Person; text: string }[] = [
      {
        to: person,
        text: `A partir de hoje, na Colmeia: ${place || moved.map((line) => line.text).join('; ')}. Qualquer dúvida, fale com a sua liderança ou com Gente.`,
      },
    ]
    if (newLeader && newLeader.id !== proposal.from.leaderId)
      messages.push({
        to: newLeader,
        text: `${displayName(person)} passa para a sua liderança a partir de hoje.`,
      })
    if (newLeader && newLeader.id === proposal.from.leaderId && moved.length > 0)
      messages.push({
        to: newLeader,
        text: `A mudança de ${displayName(person)} entrou na Colmeia hoje: ${moved.map((line) => line.text).join('; ')}.`,
      })
    if (oldLeader)
      messages.push({
        to: oldLeader,
        text: `${displayName(person)} passa para a liderança de ${newLeader ? displayName(newLeader) : 'outra pessoa'} a partir de hoje.`,
      })
    let sent = 0
    for (const message of messages) {
      if (message.to.status === 'offboarded') continue
      try {
        const userId = await direct.userByEmail(message.to.workEmail.toLowerCase())
        if (!userId) continue
        await direct.direct(userId, { text: message.text })
        sent++
      } catch (error) {
        console.error('promotion message failed', error instanceof Error ? error.name : 'error')
      }
    }
    return {
      status: 'done',
      note:
        sent === messages.length
          ? 'A pessoa e as lideranças receberam a mudança no Slack.'
          : `Avisei ${sent} de ${messages.length} pessoas no Slack; avise as outras à mão.`,
      output: { sent, total: messages.length },
    }
  }

  private async askPay(ctx: ActionContext): Promise<ActionResult> {
    const proposal = await this.approvedProposal(ctx.request.id)
    if (!proposal.payChange) return { status: 'skipped', note: 'Sem mudança de salário.' }
    if (ctx.step.feedback !== null) {
      return {
        status: 'waiting',
        note: 'O DP devolveu a mudança de salário. Gente conversa com o DP e conclui esta etapa.',
        output: { recorded: false },
      }
    }
    return {
      status: 'done',
      note: 'O DP lança o salário novo respondendo na mensagem da Colmeia.',
      output: { recorded: false },
    }
  }

  private async payApproved(ctx: ActionContext & { approverId: string }): Promise<Partial<ActionResult>> {
    const output = ctx.step.output as { recorded?: unknown } | null
    if (output?.recorded !== true)
      throw new FlowError('invalid_input', 'write the new salary before approving')
    return { note: 'O DP lançou o salário novo.' }
  }

  private async managedRequest(viewer: Viewer, requestId: string) {
    const request = await this.deps.engine.requestOf(requestId)
    if (request?.kind !== 'position_change' || !request.personId) {
      throw new PromotionError('not_found', 'position change not found')
    }
    const person = await this.deps.core.getPerson(request.personId)
    if (!person) throw new PromotionError('not_found', 'position change not found')
    return { request, person, viewer }
  }

  async payView(viewer: Viewer, requestId: string): Promise<PayView> {
    if (!viewer.roles.includes('payroll')) throw new PromotionError('forbidden', 'only payroll reads pay')
    const { person } = await this.managedRequest(viewer, requestId)
    const proposal = await this.proposalOf(requestId)
    const read = async (personId: string) => {
      try {
        return await this.deps.core.readField(viewer, personId, 'salary', PURPOSE)
      } catch (error) {
        if (error instanceof FieldReadDenied) return null
        throw error
      }
    }
    const current = await read(person.id)
    const proposed = proposal?.output.to.positionId ?? person.positionId
    const positionId =
      (await this.deps.core.listPositions()).find((item) => item.id === proposed)?.mergedInto ?? proposed
    if (!positionId) return { current: current ? salaryText(current) : null, band: null }
    const peers = (await this.deps.core.listPeople()).filter(
      (item) => item.positionId === positionId && item.id !== person.id && item.status === 'active',
    )
    const values: number[] = []
    for (const peer of peers) {
      const value = Number(await read(peer.id))
      if (Number.isFinite(value) && value > 0) values.push(value)
    }
    values.sort((a, b) => a - b)
    const low = values[0]
    const high = values[values.length - 1]
    return {
      current: current ? salaryText(current) : null,
      band:
        low !== undefined && high !== undefined
          ? { low: salaryText(low.toFixed(2)), high: salaryText(high.toFixed(2)), people: values.length }
          : null,
    }
  }

  async recordSalary(viewer: Viewer, requestId: string, text: string): Promise<{ salary: string }> {
    if (!viewer.roles.includes('payroll')) throw new PromotionError('forbidden', 'only payroll records pay')
    const { person } = await this.managedRequest(viewer, requestId)
    const step = byAction(await this.deps.engine.stepsOf(requestId), 'ask_pay')
    if (step?.status !== 'awaiting_approval') {
      throw new PromotionError('invalid_state', 'the pay step is not waiting for payroll')
    }
    const salary = parseSalary(text)
    if (!salary) throw new PromotionError('invalid_input', 'the salary is not a value')
    const today = new Date().toISOString().slice(0, 10)
    const planned = (await this.proposalOf(requestId))?.output.effectiveDate
    const effectiveDate = planned && planned < today ? planned : today
    const recorded = await recordSalary(
      this.deps.core,
      viewer,
      person.id,
      { effectiveDate, amount: salary, reason: 'promotion' },
      'replace',
    )
    if (recorded.status !== 'ok') {
      throw new PromotionError('invalid_state', 'the salary history does not take another entry')
    }
    await this.deps.core.appendEvent({
      id: eventId(`salary_changed:${requestId}`),
      personId: person.id,
      type: 'salary_changed',
      occurredAt: new Date().toISOString(),
      source: AGENT,
      tier: 'pay',
      summary: 'Salário ajustado com a mudança de cargo',
      ref: requestRef(requestId),
    })
    await this.deps.engine.patchStep(requestId, step.key, () => ({ output: { recorded: true } }))
    await this.deps.engine.approveStep(viewer, requestId, step.key)
    return { salary: salaryText(salary) }
  }

  private async readable(viewer: Viewer, requestId: string): Promise<void> {
    if (viewer.roles.includes('people_team') || viewer.roles.includes('payroll')) return
    try {
      await this.deps.engine.view(viewer, requestId)
    } catch (error) {
      if (error instanceof FlowError) throw new PromotionError('not_found', 'position change not found')
      throw error
    }
  }

  async details(viewer: Viewer, requestId: string): Promise<PromotionDetails> {
    await this.readable(viewer, requestId)
    const { request, person } = await this.managedRequest(viewer, requestId)
    const [steps, proposal, names, { chain, approvers, next }] = await Promise.all([
      this.deps.engine.stepsOf(requestId),
      this.proposalOf(requestId),
      this.names(),
      this.leadershipOf(person.id, request.requestedBy),
    ])
    const read = (id: string | null | undefined) =>
      id ? this.deps.core.getPerson(id).then(refOf) : Promise.resolve(null)
    const isIn = (people: readonly Person[]) => people.some((leader) => leader.id === viewer.personId)
    const leadership = byAction(steps, 'ask_leadership')
    const applied = byAction(steps, 'apply_change')
    const status: PromotionDetails['status'] =
      request.status === 'cancelled' || request.status === 'failed' || request.status === 'done'
        ? request.status
        : applied?.status === 'done'
          ? 'applied'
          : leadership?.status === 'done'
            ? 'approved'
            : proposal?.step.status === 'done'
              ? 'leadership'
              : 'proposal'
    const from = proposal?.output.from ?? placeOf(person)
    return {
      requestId: request.id,
      person: { id: person.id, name: person.name, startDate: person.startDate },
      ask: {
        by: await read(request.requestedBy),
        at: request.createdAt,
        source: request.source,
        text: request.requestText,
      },
      from,
      to: proposal?.output.to ?? null,
      fromNames: placeNames(from, names),
      toNames: proposal ? placeNames(placeAfter(from, proposal.output), names) : null,
      changes: proposal
        ? changes(proposal.output.from, proposal.output.to, names).map((line) => line.text)
        : [],
      effectiveDate: proposal?.output.effectiveDate ?? null,
      payChange: proposal?.output.payChange ?? false,
      summary: proposal?.output.summary ?? null,
      history: proposal?.output.history ?? [],
      adjustment:
        isPeopleTeam(viewer) || viewer.roles.includes('payroll') ? (proposal?.step.feedback ?? null) : null,
      approvedBy: await read(proposal?.output.approvedBy),
      leadership: refOf(next),
      leadershipDecision: isIn(approvers) ? 'own' : isPeopleTeam(viewer) && !isIn(chain) ? 'instead' : 'none',
      canCorrect: viewer.roles.includes('people_team') && proposal?.step.status === 'awaiting_approval',
      status,
    }
  }

  async correct(viewer: Viewer, requestId: string, patch: ProposalPatch): Promise<PromotionDetails> {
    if (!viewer.roles.includes('people_team')) {
      throw new PromotionError('forbidden', 'only the people team corrects a proposal')
    }
    const { person } = await this.managedRequest(viewer, requestId)
    const proposal = await this.proposalOf(requestId)
    if (proposal?.step.status !== 'awaiting_approval') {
      throw new PromotionError('invalid_state', 'the proposal can change only while it waits for approval')
    }
    const names = await this.names()
    if (patch.positionId && !this.canUsePosition(names, patch.positionId, proposal.output.to.positionId))
      throw new PromotionError('invalid_input', 'unknown position')
    if (patch.seniorityId && !this.canUseSeniority(names, patch.seniorityId, proposal.output.to.seniorityId))
      throw new PromotionError('invalid_input', 'unknown seniority')
    if (patch.teamId && !names.teams.some((item) => item.id === patch.teamId))
      throw new PromotionError('invalid_input', 'unknown team')
    if (patch.leaderId && !(await this.validLeader(person, patch.leaderId, names)))
      throw new PromotionError('invalid_input', 'the leader is not valid for this person')
    const today = new Date().toISOString().slice(0, 10)
    if (patch.effectiveDate && patch.effectiveDate < today)
      throw new PromotionError('invalid_input', 'the date is in the past')
    const output: ProposalOutput = {
      ...proposal.output,
      to: {
        positionId: patch.positionId !== undefined ? patch.positionId : proposal.output.to.positionId,
        seniorityId: patch.seniorityId !== undefined ? patch.seniorityId : proposal.output.to.seniorityId,
        teamId: patch.teamId !== undefined ? patch.teamId : proposal.output.to.teamId,
        leaderId: patch.leaderId !== undefined ? patch.leaderId : proposal.output.to.leaderId,
      },
      ...(patch.effectiveDate ? { effectiveDate: patch.effectiveDate } : {}),
      ...(patch.payChange !== undefined ? { payChange: patch.payChange } : {}),
    }
    await this.deps.engine.patchStep(requestId, proposal.step.key, () => ({
      output,
      note: `${proposalNote(output, names)}. Corrigida por Gente.`,
    }))
    return this.details(viewer, requestId)
  }
}
