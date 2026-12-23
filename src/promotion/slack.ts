import type { AgentActionLog } from '../agents/actions.js'
import type { ModelGateway } from '../agents/gateway.js'
import type { CoreStore } from '../core/store.js'
import type { Person, Viewer } from '../core/types.js'
import type { FlowEngine } from '../flows/engine.js'
import type { FlowRequest, FlowStep } from '../flows/model.js'
import {
  createFlowRequestSlackHandler,
  type FlowSlackKind,
  flowSlackText,
  type RequestProgress,
  type StepDetail,
  type StepReply,
} from '../flows/slack.js'
import {
  changes,
  PROMOTION_PREFIX,
  type ProposalOutput,
  parseSalary,
  proposalOutputSchema,
  shortDate,
} from './model.js'
import { PromotionError, type PromotionService } from './service.js'

export type PromotionSlackDeps = {
  service: PromotionService
  engine: FlowEngine
  core: CoreStore
  gateway: ModelGateway
  actions: AgentActionLog
  viewerOf(personId: string): Promise<Viewer | undefined>
}

const firstName = (person: Pick<Person, 'name' | 'preferredName'>) =>
  (person.preferredName ?? person.name).trim().split(/\s+/)[0] ?? person.name

const byAction = (steps: readonly FlowStep[], action: string) =>
  steps.find((step) => step.definition.action === action)

export const promotionSlackText = {
  opened: (name: string) =>
    `Abri o pedido de mudança de ${name}. A IA monta a proposta com o histórico, Gente confere, a liderança acima de você aprova, e eu aviso aqui a cada etapa. ${name} não fica sabendo pela Colmeia antes da sua conversa.`,
  proposal: (date: string) => `A IA montou a proposta, a partir de ${shortDate(date)}. Gente confere.`,
  leadership: (date: string) =>
    `Gente aprovou a proposta, a partir de ${shortDate(date)}. Falta a liderança.`,
  approved: (date: string) =>
    `Aprovado. A mudança entra na Colmeia em ${shortDate(date)}; converse com a pessoa antes desse dia.`,
  applied: (date: string) => `A mudança entrou na Colmeia em ${shortDate(date)}.`,
  done: 'Mudança concluída.',
  cancelled: 'Gente cancelou o pedido de mudança.',
  failed: 'O pedido parou numa etapa e Gente foi avisada.',
  askSalary: 'Para aprovar, responda aqui com o salário novo, por exemplo 8.500,00.',
  noValue: 'Não achei o valor. Escreva só o salário novo, por exemplo 8.500,00.',
  recorded: (salary: string) => `Lancei o salário novo de ${salary} e aprovei a etapa.`,
}

export async function promotionProgress(
  request: FlowRequest,
  steps: readonly FlowStep[],
): Promise<RequestProgress> {
  if (request.status === 'cancelled') return { status: 'cancelled', text: promotionSlackText.cancelled }
  if (request.status === 'failed') return { status: 'failed', text: promotionSlackText.failed }
  if (request.status === 'done') return { status: 'done', text: promotionSlackText.done }
  const proposalStep = byAction(steps, 'draft_change')
  const proposal = proposalStep ? proposalOutputSchema.safeParse(proposalStep.output) : undefined
  if (!proposalStep || !proposal?.success) return { status: 'plan', text: null }
  const date = proposal.data.effectiveDate
  if (proposalStep.status === 'awaiting_approval')
    return { status: `proposal:${date}`, text: promotionSlackText.proposal(date) }
  if (proposalStep.status !== 'done') return { status: 'plan', text: null }
  if (byAction(steps, 'apply_change')?.status === 'done')
    return { status: 'applied', text: promotionSlackText.applied(date) }
  if (byAction(steps, 'ask_leadership')?.status === 'done')
    return { status: `approved:${date}`, text: promotionSlackText.approved(date) }
  return { status: `leadership:${date}`, text: promotionSlackText.leadership(date) }
}

export function promotionSlack(deps: PromotionSlackDeps) {
  const outline = async (proposal: ProposalOutput) => {
    const names = await deps.service.names()
    const moved = changes(proposal.from, proposal.to, names).map((line) => line.text)
    return [
      ...(moved.length ? moved : ['Cargo, time e liderança continuam']),
      `A partir de ${shortDate(proposal.effectiveDate)}`,
      proposal.payChange ? 'Salário: muda, e o DP lança o valor no dia' : 'Salário: não muda',
    ]
  }

  const detail: StepDetail = async (request, step, recipient) => {
    if (!step) return []
    const proposalStep = byAction(await deps.engine.stepsOf(request.id), 'draft_change')
    const parsed = proposalStep ? proposalOutputSchema.safeParse(proposalStep.output) : undefined
    if (!parsed?.success) return []
    const proposal = parsed.data
    const action = step.definition.action
    if (action === 'draft_change') {
      return [
        ...(await outline(proposal)),
        `Por quê: ${proposal.summary}`,
        ...(proposal.history.length
          ? [
              'Histórico:',
              ...proposal.history
                .slice(0, 5)
                .map((line) => `• ${shortDate(line.date)}/${line.date.slice(0, 4)}: ${line.text}`),
            ]
          : []),
      ]
    }
    if (action === 'ask_leadership') return [...(await outline(proposal)), `Por quê: ${proposal.summary}`]
    if (action === 'ask_pay') {
      const viewer = await deps.viewerOf(recipient.id)
      if (!viewer?.roles.includes('payroll')) return []
      const pay = await deps.service.payView(viewer, request.id)
      return [
        ...(await outline(proposal)).filter((line) => !line.startsWith('Salário')),
        `Salário atual: ${pay.current ?? 'não informado'}`,
        pay.band
          ? `No cargo novo hoje: ${pay.band.low} a ${pay.band.high} (${pay.band.people} ${pay.band.people === 1 ? 'pessoa' : 'pessoas'})`
          : 'No cargo novo hoje: ninguém com salário informado',
        promotionSlackText.askSalary,
      ]
    }
    if (step.owner === 'leader' && !action)
      return outline(proposal).then((lines) => lines.filter((line) => !line.startsWith('Salário')))
    return []
  }

  const reply: StepReply = {
    wants: (step) => step.definition.action === 'ask_pay' && step.status === 'awaiting_approval',
    answer: async (viewer, request, _step, text) => {
      if (!viewer.roles.includes('payroll')) return { text: flowSlackText.cannotDecide, done: false }
      if (!parseSalary(text)) return { text: promotionSlackText.noValue, done: false }
      try {
        const { salary } = await deps.service.recordSalary(viewer, request.id, text)
        return { text: promotionSlackText.recorded(salary), done: true }
      } catch (error) {
        if (error instanceof PromotionError && error.code === 'invalid_state')
          return { text: flowSlackText.changed, done: true }
        throw error
      }
    },
  }

  const kind: FlowSlackKind = { kind: 'position_change', detail, reply, notifiesPhone: true }
  const handler = createFlowRequestSlackHandler({
    engine: deps.engine,
    core: deps.core,
    gateway: deps.gateway,
    actions: deps.actions,
    kind: 'position_change',
    requestKind: 'promotion',
    prefix: PROMOTION_PREFIX,
    allowSelf: false,
    opened: (_request, person) => promotionSlackText.opened(firstName(person)),
    progress: promotionProgress,
  })
  return { kind, handler }
}
