import { localClock } from '../admission/time.js'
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
  type StepConfirmation,
  type StepDetail,
  type StepFollowUps,
} from '../flows/slack.js'
import { EXIT_EMAIL } from './emails.js'
import type { MailRoutes } from './mail-route.js'
import {
  askedByLeaver,
  type ConversationOutput,
  conversationOutputSchema,
  exitOutputSchema,
  noticeText,
  OFFBOARDING_PREFIX,
  shortDate,
} from './model.js'
import type { OffboardingService } from './service.js'
import { RECORD_TALK } from './talk-model.js'

export type OffboardingSlackDeps = {
  service: OffboardingService
  mail?: MailRoutes
  linkTo?: (requestId: string) => string
  ownPage?: string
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

const pageLink = (ownPage?: string) =>
  ownPage ? `<${ownPage}|a sua página de saída>` : 'a sua página de saída na Colmeia'

export const offboardingSlackText = {
  askOnPage: (ownPage?: string) =>
    `Ainda não enviei nada. Para pedir a saída, abra ${pageLink(ownPage)}.\nO time de Gente e o DP leem o pedido na hora. A sua liderança só fica sabendo depois que o time de Gente aceitar.`,
  askPeople: 'Não enviei nada. Para falar da sua saída, procure o time de Gente.',
  alreadyAsked: (ownPage?: string) =>
    `O seu pedido de saída já está com o time de Gente e o DP. Para acompanhar ou cancelar, abra ${pageLink(ownPage)}.`,
  opened: (name: string) =>
    `Abri o pedido de desligamento de ${name}. A IA propõe o último dia e o aviso, Gente confere antes de qualquer passo, e eu aviso aqui a cada etapa. ${name} não fica sabendo pela Colmeia antes da sua conversa.`,
  ownRequest: (name: string) =>
    `${name} pediu para sair. Só o time de Gente e o DP sabem. A liderança só vê depois que você aprovar.`,
  exit: (lastDay: string, notice: string | null) =>
    `A IA propôs o último dia em ${[shortDate(lastDay), notice].filter(Boolean).join(', ')}. Gente confere.`,
  approved: (lastDay: string, notice: string | null) =>
    `Gente aprovou: último dia em ${[shortDate(lastDay), notice].filter(Boolean).join(', ')}.`,
  ended: (lastDay: string) => `Vínculo encerrado em ${shortDate(lastDay)}. Os acessos estão sendo revogados.`,
  confirmAfterTalk: (plan: { lastDay: string; onLastDay: boolean }) =>
    plan.onLastDay
      ? `Confirme aqui só depois de conversar. O e-mail da Árvore é suspenso às 18h de ${shortDate(plan.lastDay)}, e o Slack fica aberto até as 19h.`
      : 'Confirme aqui só depois de conversar: o e-mail da Árvore é suspenso na hora, e o Slack fica aberto por mais uma hora.',
  confirmation: (plan: { name: string; lastDay: string; onLastDay: boolean }) => ({
    button: 'A conversa aconteceu',
    title: 'A conversa já aconteceu?',
    text: plan.onLastDay
      ? `O e-mail da Árvore de ${plan.name} é suspenso às 18h de ${shortDate(plan.lastDay)}. O Slack fica aberto até as 19h.`
      : `O e-mail da Árvore de ${plan.name} é suspenso agora. O Slack fica aberto por mais uma hora, para as despedidas.`,
    yes: plan.onLastDay ? 'Sim, aconteceu' : 'Sim, suspender o e-mail',
    no: 'Ainda não',
  }),
  confirmed: (cutoff: NonNullable<ConversationOutput['cutoff']>, lastDay: string, timeZone: string) => {
    const at = (system: 'google' | 'slack') =>
      new Date(cutoff.lines.find((line) => line.system === system)?.at ?? cutoff.confirmedAt)
    const now = at('google').toISOString() === cutoff.confirmedAt
    const talk = `Você confirmou a conversa às ${localClock(new Date(cutoff.confirmedAt), timeZone)}.`
    return now
      ? `${talk}\nO e-mail da Árvore está sendo suspenso. O Slack fica aberto até as ${localClock(at('slack'), timeZone)}.`
      : `${talk}\nO e-mail da Árvore é suspenso às ${localClock(at('google'), timeZone)} de ${shortDate(lastDay)}, e o Slack fica aberto até as ${localClock(at('slack'), timeZone)}.`
  },
  askMail: (name: string) =>
    `Alguém precisa receber os e-mails que chegarem para ${name}? O time de Gente confirma antes.`,
  mine: 'Eu recebo',
  readEmail: 'Ler o e-mail',
  recordTalk: 'Registrar a conversa',
  someoneElse: 'Outra pessoa',
  nobody: 'Ninguém precisa',
  mailMine: (name: string) =>
    `Pedido feito: você recebe os e-mails de ${name} depois do ok do time de Gente.`,
  mailNobody: (name: string) => `Certo, ninguém recebe os e-mails que chegarem para ${name}.`,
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
  const notice = byAction(steps, 'prepare_severance') ? noticeText(exit.data.notice) : null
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
    if (!step) {
      return askedByLeaver(request) ? [offboardingSlackText.ownRequest(await leaverName(request))] : []
    }
    if (step.definition.action === 'prepare_conversation') {
      const script = conversationOutputSchema.safeParse(step.output)
      const plan = await deps.service.cutPlan(request.id)
      return [
        ...(script.success
          ? ['Roteiro para a conversa:', ...script.data.points.map((point) => `• ${point}`)]
          : []),
        ...(plan ? [offboardingSlackText.confirmAfterTalk(plan)] : []),
      ]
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
  const confirm = async (request: FlowRequest, step: FlowStep): Promise<StepConfirmation | null> => {
    if (step.definition.action !== 'prepare_conversation') return null
    const plan = await deps.service.cutPlan(request.id)
    if (!plan) return null
    return {
      ...offboardingSlackText.confirmation(plan),
      done: (_request, done) => {
        const output = conversationOutputSchema.safeParse(done.output).data
        return output?.cutoff
          ? offboardingSlackText.confirmed(output.cutoff, output.lastDay, deps.service.timeZone)
          : 'Você confirmou a conversa.'
      },
    }
  }
  const leaverName = async (request: FlowRequest) => {
    const person = request.personId ? await deps.core.getPerson(request.personId) : undefined
    return person ? firstName(person) : 'quem está saindo'
  }
  const { mail } = deps
  const followUp: StepFollowUps | undefined = mail && {
    async ask(request, step) {
      const output = conversationOutputSchema.safeParse(step.output).data
      if (step.definition.action !== 'prepare_conversation' || !output?.cutoff || output.mail) return null
      const url = deps.linkTo?.(request.id)
      return {
        text: offboardingSlackText.askMail(await leaverName(request)),
        choices: [
          { text: offboardingSlackText.mine, choice: 'mine', style: 'primary' },
          ...(url ? [{ text: offboardingSlackText.someoneElse, choice: 'other', url }] : []),
          { text: offboardingSlackText.nobody, choice: 'nobody' },
        ],
      }
    },
    async choose(viewer, request, _step, choice) {
      const name = await leaverName(request)
      if (choice !== 'mine' && choice !== 'nobody') return null
      await mail.choose(viewer, request.id, choice === 'mine' ? viewer.personId : null)
      return choice === 'mine' ? offboardingSlackText.mailMine(name) : offboardingSlackText.mailNobody(name)
    },
  }
  const kind: FlowSlackKind = {
    kind: 'offboarding',
    detail,
    confirm,
    followUp,
    review: (request, step) => {
      const url = deps.linkTo?.(request.id)
      if (!url) return null
      const { action } = step.definition
      if (action === EXIT_EMAIL)
        return { text: offboardingSlackText.readEmail, url: `${url}/emails/${step.key}` }
      return action === RECORD_TALK ? { text: offboardingSlackText.recordTalk, url: `${url}/talk` } : null
    },
  }
  const handler = createFlowRequestSlackHandler({
    engine: deps.engine,
    core: deps.core,
    gateway: deps.gateway,
    actions: deps.actions,
    kind: 'offboarding',
    requestKind: 'offboarding',
    prefix: OFFBOARDING_PREFIX,
    allowSelf: true,
    open: (viewer, person, text) => deps.service.openInSlack(viewer, person.id, text),
    instead: async (viewer, person) => {
      if (viewer.personId !== person.id) return null
      const door = await deps.service.ownDoor(person.id)
      if (door.asked) return offboardingSlackText.alreadyAsked(deps.ownPage)
      return door.open ? offboardingSlackText.askOnPage(deps.ownPage) : offboardingSlackText.askPeople
    },
    opened: (_request, person) => offboardingSlackText.opened(firstName(person)),
    progress: offboardingProgress,
  })
  return { kind, handler }
}
