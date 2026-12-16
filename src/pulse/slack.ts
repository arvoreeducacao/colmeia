import type { SlackRequestHandler } from '../slack/door.js'
import type { SlackBlock, SlackMessage } from '../slack/web-api.js'
import type { Draft, Question, SurveyKind } from './model.js'
import type { PulseService } from './service.js'

export const PULSE_PREFIX = 'pulse:'

const shortDate = (date: string) => `${Number(date.slice(8, 10))}/${Number(date.slice(5, 7))}`

export const scaleHint: Record<Question['kind'], string> = {
  scale: '1 a 5, de discordo totalmente a concordo totalmente',
  nps: '0 a 10',
  open: 'resposta livre',
}

export const pulseText = {
  intro: (name: string, kind: SurveyKind, survey: string, closesOn: string) =>
    `Oi, ${name}! Começou ${kind === 'survey' ? 'a pesquisa de clima' : 'uma pesquisa rápida'} *${survey}*, aberta até ${shortDate(closesOn)}. Responda aqui mesmo, do seu jeito. A resposta é anônima: o time de Gente e as lideranças veem só números e temas de grupos com 5 pessoas ou mais, nunca a resposta de alguém.`,
  answerHint: 'Pode responder tudo numa mensagem só, por exemplo "1: 4, 2: 5" e um comentário se quiser.',
  confirm: 'Pronto! Confira o que eu entendi:',
  fixHint: 'Se algo estiver errado, escreva aqui a correção. Se estiver certo, escolha como enviar:',
  skipped: 'sem resposta',
  sendAnonymous: 'Enviar anônima',
  sendIdentified: 'Enviar com meu nome',
  sentAnonymous: 'Enviado sem o seu nome. Obrigado!',
  sentIdentified:
    'Enviado com o seu nome. O time de Gente vê as suas respostas junto com quem você é; as lideranças continuam vendo só o agregado. Obrigado!',
  reminder: (closesOn: string) =>
    `Oi! A pesquisa fica aberta até ${shortDate(closesOn)}. Se puder, responda aqui na conversa: leva poucos minutos.`,
  closedSent: 'A pesquisa fechou. Enviei o que você já tinha respondido, sem o seu nome. Obrigado!',
  surveyClosed: 'Esta pesquisa já fechou. Obrigado!',
  alreadySent: 'As suas respostas já foram enviadas. Obrigado!',
  notYours: 'Esta conversa é com outra pessoa.',
  report: (survey: string, answered: number, invited: number, url: string) =>
    `A pesquisa *${survey}* fechou com ${answered} de ${invited} respostas. Os números e os temas estão em <${url}|Colmeia>.`,
}

export function questionsMessage(
  questions: readonly Question[],
  first: number,
  intro?: string,
): SlackMessage {
  const lines = questions.map(
    (question, index) => `*${first + index + 1}.* ${question.text} _(${scaleHint[question.kind]})_`,
  )
  const text = [intro, ...lines, pulseText.answerHint].filter(Boolean).join('\n\n')
  return { text }
}

export function summaryLines(questions: readonly Question[], draft: Draft): string[] {
  return questions.map((question, index) => {
    const value = draft.values[question.key]
    const text = draft.texts[question.key]
    const parts = [
      question.kind === 'open' ? null : value === undefined ? null : String(value),
      text ? `"${text}"` : null,
    ].filter(Boolean)
    return `*${index + 1}.* ${question.text} → ${parts.length ? parts.join(' ') : `_${pulseText.skipped}_`}`
  })
}

export function confirmMessage(ref: string, questions: readonly Question[], draft: Draft): SlackMessage {
  const summary = [pulseText.confirm, ...summaryLines(questions, draft)].join('\n')
  const blocks: SlackBlock[] = [
    { type: 'section', text: { type: 'mrkdwn', text: summary.slice(0, 2900) } },
    { type: 'section', text: { type: 'mrkdwn', text: pulseText.fixHint } },
    {
      type: 'actions',
      block_id: 'pulse_send',
      elements: [
        {
          type: 'button',
          action_id: 'pulse_anonymous',
          style: 'primary',
          text: { type: 'plain_text', text: pulseText.sendAnonymous },
          value: JSON.stringify({ ref, choice: 'anonymous' }),
        },
        {
          type: 'button',
          action_id: 'pulse_identified',
          text: { type: 'plain_text', text: pulseText.sendIdentified },
          value: JSON.stringify({ ref, choice: 'identified' }),
        },
      ],
    },
  ]
  return { text: `${summary}\n\n${pulseText.fixHint}`, blocks }
}

const inviteOf = (subjectRef: string) => subjectRef.slice(PULSE_PREFIX.length)

export function createPulseSlackHandler(service: PulseService): SlackRequestHandler {
  return {
    kind: null,
    prefix: PULSE_PREFIX,
    async start() {
      throw new Error('climate conversations start from Colmeia')
    },
    reply: (viewer, subjectRef, text) => service.reply(viewer, inviteOf(subjectRef), text),
    choose: (viewer, subjectRef, choice) => service.choose(viewer, inviteOf(subjectRef), choice),
    update: (subjectRef, notified) => service.threadUpdate(inviteOf(subjectRef), notified),
    awaitingReply: (subjectRef) => service.awaitingReply(inviteOf(subjectRef)),
    failure: () => null,
  }
}
