import type { AgentActionLog } from '../agents/actions.js'
import type { ModelGateway } from '../agents/gateway.js'
import type { CoreStore } from '../core/store.js'
import type { Person, Viewer } from '../core/types.js'
import type { FlowEngine } from '../flows/engine.js'
import type { FlowRequest, FlowStep } from '../flows/model.js'
import {
  createFlowRequestSlackHandler,
  type FlowSlackKind,
  type RequestProgress,
  type StepDetail,
} from '../flows/slack.js'
import {
  conversationOutputSchema,
  exitOutputSchema,
  noticeText,
  OFFBOARDING_PREFIX,
  shortDate,
} from './model.js'
import type { OffboardingService } from './service.js'

export type OffboardingSlackDeps = {
  service: OffboardingService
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

export const offboardingSlackText = {
  opened: (name: string, self: boolean) =>
    self
      ? 'Abri o seu pedido de desligamento. Gente confere o plano e o último dia antes de qualquer passo, e eu aviso aqui a cada etapa.'
      : `Abri o pedido de desligamento de ${name}. A IA propõe o último dia e o aviso, Gente confere antes de qualquer passo, e eu aviso aqui a cada etapa. ${name} não fica sabendo pela Colmeia antes da sua conversa.`,
  exit: (lastDay: string, notice: string) =>
    `A IA propôs o último dia em ${shortDate(lastDay)}, ${notice}. Gente confere.`,
  approved: (lastDay: string, notice: string) =>
    `Gente aprovou: último dia em ${shortDate(lastDay)}, ${notice}.`,
  ended: (lastDay: string) => `Vínculo encerrado em ${shortDate(lastDay)}. Os acessos estão sendo revogados.`,
  done: 'Desligamento concluído.',
  cancelled: 'Gente cancelou o pedido de desligamento.',
  failed: 'O pedido parou numa etapa e Gente foi avisada.',
}

export async function offboardingProgress(
  request: FlowRequest,
  steps: readonly FlowStep[],
): Promise<RequestProgress> {
  if (request.status === 'cancelled') return { status: 'cancelled', text: offboardingSlackText.cancelled }
  if (request.status === 'failed') return { status: 'failed', text: offboardingSlackText.failed }
  if (request.status === 'done') return { status: 'done', text: offboardingSlackText.done }
  const exitStep = byAction(steps, 'draft_exit')
  const exit = exitStep ? exitOutputSchema.safeParse(exitStep.output) : undefined
  if (!exitStep || !exit?.success) return { status: 'plan', text: null }
  const notice = noticeText(exit.data.notice)
  if (exitStep.status === 'awaiting_approval') {
    return { status: `exit:${exit.data.lastDay}`, text: offboardingSlackText.exit(exit.data.lastDay, notice) }
  }
  if (exitStep.status !== 'done') return { status: 'plan', text: null }
  const end = byAction(steps, 'end_contract')
  if (end && (end.status === 'done' || (end.status === 'waiting' && end.output))) {
    return { status: 'ended', text: offboardingSlackText.ended(exit.data.lastDay) }
  }
  return {
    status: `approved:${exit.data.lastDay}`,
    text: offboardingSlackText.approved(exit.data.lastDay, notice),
  }
}

export function offboardingSlack(deps: OffboardingSlackDeps) {
  const detail: StepDetail = async (request, step, recipient) => {
    if (!step) return []
    if (step.definition.action === 'prepare_conversation') {
      const script = conversationOutputSchema.safeParse(step.output)
      return script.success
        ? ['Roteiro para a conversa:', ...script.data.points.map((point) => `• ${point}`)]
        : []
    }
    const viewer = await deps.viewerOf(recipient.id)
    if (!viewer) return []
    const reads = viewer.roles.includes('people_team') || viewer.roles.includes('payroll')
    if (!reads) return []
    if (step.definition.action === 'draft_exit') {
      const details = await deps.service.details(viewer, request.id)
      return [`Tipo: ${details.exitType ?? 'não informado'}`, `Motivo: ${details.reason ?? 'não informado'}`]
    }
    if (step.definition.action === 'prepare_severance') {
      const details = await deps.service.details(viewer, request.id)
      return details.severance.length
        ? ['Entra na rescisão:', ...details.severance.map((item) => `• ${item}`)]
        : []
    }
    return []
  }
  const kind: FlowSlackKind = { kind: 'offboarding', detail }
  const handler = createFlowRequestSlackHandler({
    engine: deps.engine,
    core: deps.core,
    gateway: deps.gateway,
    actions: deps.actions,
    kind: 'offboarding',
    requestKind: 'offboarding',
    prefix: OFFBOARDING_PREFIX,
    allowSelf: true,
    opened: (request, person) =>
      offboardingSlackText.opened(firstName(person), request.requestedBy === person.id),
    progress: offboardingProgress,
  })
  return { kind, handler }
}
