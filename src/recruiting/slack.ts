import type { Viewer } from '../core/types.js'
import { isPeopleTeam } from '../flows/policy.js'
import type { HandlerResult, SlackRequestHandler } from '../slack/door.js'
import type { SlackBlock, SlackMessage } from '../slack/web-api.js'
import { RecruitingError } from './context.js'
import type { RecruitingServices } from './services.js'
import type { Opening } from './types.js'
import type { RecruitingViews } from './views.js'

const PREFIX = 'opening:'

const escapeText = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

const money = (value: number) => `R$ ${value.toLocaleString('pt-BR')}`

const workplaceNames = { remote: 'remoto', hybrid: 'híbrido', onsite: 'presencial' } as const

export const slackText = {
  questionsIntro: 'Antes do rascunho, preciso saber:',
  orWrite: 'Clique numa opção ou responda aqui na conversa.',
  noted: (question: string, answer: string) => `*${escapeText(question)}*\n${escapeText(answer)}`,
  awaitingApproval: 'Foi para o time de Gente aprovar. Aviso aqui quando abrir.',
  changesRequested: 'O time de Gente pediu ajuste no rascunho. A IA está refazendo e aviso quando voltar.',
  opened: (title: string) => `A vaga *${escapeText(title)}* está aberta. A IA começou a triagem.`,
  closed: (title: string) => `A vaga *${escapeText(title)}* foi fechada.`,
  withApproval: 'O rascunho está com o time de Gente para aprovar.',
  requestFailed:
    'Não consegui responder agora. O pedido ficou salvo na vaga, e dá para tentar de novo por lá:',
  onlyLeaders:
    'Quem pede vaga é a liderança do time ou o time de Gente. Se você precisa de alguém no seu time, fale com a sua liderança.',
  notYours: 'Só quem pediu a vaga, a liderança dela ou o time de Gente responde por aqui.',
  seeOpening: 'Ver a vaga na Colmeia',
}

const refOf = (opening: Pick<Opening, 'id'>) => `${PREFIX}${opening.id}`
const idOf = (subjectRef: string) => subjectRef.slice(PREFIX.length)

export function createOpeningSlackHandler(deps: {
  services: RecruitingServices
  views: RecruitingViews
  baseUrl: string
}): SlackRequestHandler {
  const { services, views } = deps
  const { store } = services.context.deps
  const link = (opening: Opening) =>
    `<${deps.baseUrl.replace(/\/$/, '')}/openings/${opening.id}|${slackText.seeOpening}>`

  const questionsMessage = (opening: Opening): SlackMessage => {
    const answered = new Set(opening.intake.answers.map((a) => a.questionId))
    const open = opening.intake.questions.filter((q) => !answered.has(q.id))
    const blocks: SlackBlock[] = [
      { type: 'section', text: { type: 'mrkdwn', text: slackText.questionsIntro } },
    ]
    for (const question of open) {
      blocks.push({ type: 'section', text: { type: 'mrkdwn', text: `*${escapeText(question.question)}*` } })
      if (question.options.length > 0) {
        blocks.push({
          type: 'actions',
          block_id: `question_${question.id}`.slice(0, 255),
          elements: question.options.slice(0, 5).map((option, index) => ({
            type: 'button',
            action_id: `choose_${index}`,
            text: { type: 'plain_text', text: option.slice(0, 75) },
            value: JSON.stringify({ ref: refOf(opening), choice: `${question.id}:${index}` }),
          })),
        })
      }
    }
    blocks.push({ type: 'context', elements: [{ type: 'mrkdwn', text: slackText.orWrite }] })
    return {
      text: [slackText.questionsIntro, ...open.map((q) => q.question)].join('\n'),
      blocks,
    }
  }

  const draftMessage = (opening: Opening): SlackMessage => {
    const draft = opening.draft
    const lines = [`Rascunho pronto: *${escapeText(opening.title)}*`]
    if (draft?.pay) {
      const range = draft.pay.max ? `${money(draft.pay.min)} a ${money(draft.pay.max)}` : money(draft.pay.min)
      lines.push(`Faixa: ${range}${draft.pay.commission ? ' mais comissão' : ''}`)
    }
    if (draft) {
      const where = [workplaceNames[draft.workplace.mode], draft.workplace.city].filter(Boolean).join(' em ')
      lines.push(`Onde: ${where}`)
    }
    lines.push(`${slackText.awaitingApproval} ${link(opening)}`)
    return { text: lines.join('\n') }
  }

  const stateMessages = (opening: Opening): SlackMessage[] => {
    if (opening.status === 'intake') return [questionsMessage(opening)]
    if (opening.status === 'awaiting_approval') return [draftMessage(opening)]
    if (opening.status === 'changes_requested') return [{ text: slackText.changesRequested }]
    if (opening.status === 'open') return [{ text: `${slackText.opened(opening.title)} ${link(opening)}` }]
    return [{ text: slackText.closed(opening.title) }]
  }

  const result = (opening: Opening, messages: SlackMessage[], replace?: SlackMessage): HandlerResult => ({
    status: opening.status,
    messages,
    ...(replace ? { replace } : {}),
  })

  const load = async (subjectRef: string) => {
    const opening = await store.getOpening(idOf(subjectRef))
    if (!opening) throw new RecruitingError('not_found', 'opening not found')
    return opening
  }

  const answer = async (viewer: Viewer, opening: Opening, questionId: string, text: string) => {
    const question = opening.intake.questions.find((q) => q.id === questionId)
    if (!question) throw new RecruitingError('invalid_input', 'unknown question')
    const updated = await services.openings.answerIntake(viewer, opening.id, [{ questionId, answer: text }])
    const noted = { text: slackText.noted(question.question, text) }
    return { updated, noted }
  }

  return {
    kind: 'opening',
    prefix: PREFIX,
    async start(viewer, text) {
      const opening = await services.openings.requestOpening(viewer, { text })
      return { ...result(opening, stateMessages(opening)), subjectRef: refOf(opening) }
    },
    async reply(viewer, subjectRef, text) {
      const opening = await load(subjectRef)
      if (opening.status === 'intake') {
        const answered = new Set(opening.intake.answers.map((a) => a.questionId))
        const next = opening.intake.questions.find((q) => !answered.has(q.id))
        if (!next) return result(opening, [])
        const { updated, noted } = await answer(viewer, opening, next.id, text)
        return result(updated, updated.status === 'intake' ? [noted] : [noted, ...stateMessages(updated)])
      }
      if (opening.status === 'open') {
        const request = await views.ask(viewer, opening.id, text)
        const answered = request ? await services.requests.settled(opening.id, request.id) : null
        return result(await load(subjectRef), [
          { text: answered?.answer ?? `${slackText.requestFailed} ${link(opening)}` },
        ])
      }
      if (isPeopleTeam(viewer)) {
        await views.ask(viewer, opening.id, text)
        const after = await load(subjectRef)
        return result(after, stateMessages(after))
      }
      return result(opening, [{ text: `${slackText.withApproval} ${link(opening)}` }])
    },
    async choose(viewer, subjectRef, choice) {
      const opening = await load(subjectRef)
      const [questionId = '', index = ''] = choice.split(':')
      const option = opening.intake.questions.find((q) => q.id === questionId)?.options[Number(index)]
      if (opening.status !== 'intake' || option === undefined || !/^\d+$/.test(index)) {
        return result(opening, [])
      }
      const { updated, noted } = await answer(viewer, opening, questionId, option)
      const rest = updated.status === 'intake' ? [questionsMessage(updated)] : stateMessages(updated)
      return result(updated, rest, noted)
    },
    async update(subjectRef, notifiedStatus) {
      const opening = await load(subjectRef)
      if (opening.status === notifiedStatus || opening.status === 'intake') return null
      return result(opening, stateMessages(opening))
    },
    async awaitingReply(subjectRef) {
      const opening = await store.getOpening(idOf(subjectRef))
      return opening?.status === 'intake'
    },
    failure(error) {
      if (!(error instanceof RecruitingError)) return null
      if (error.code === 'forbidden') {
        return { text: error.message.includes('leaders') ? slackText.onlyLeaders : slackText.notYours }
      }
      if (error.code === 'not_found') return { text: slackText.notYours }
      return null
    },
  }
}
