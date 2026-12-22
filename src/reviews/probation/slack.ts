import type { SlackRequestHandler } from '../../slack/door.js'
import { shortDate } from './model.js'
import type { ProbationService } from './service.js'

export const PROBATION_PREFIX = 'probation:'

export const probationText = {
  askPerson: (name: string, day: number, hasLeader: boolean) =>
    `Oi, ${name}! Você está chegando aos ${day} dias por aqui. ${hasLeader ? 'A sua liderança e o time de Gente leem' : 'O time de Gente lê'} tudo o que você escrever nesta conversa. Como está sendo? Conte o que vai bem, o que está difícil e o que ajudaria agora.`,
  askLeader: (name: string, person: string, day: number, due: string) =>
    `Oi, ${name}! ${person} chega aos ${day} dias de experiência em ${shortDate(due)}. Como você vê esse começo? Conte o que vai bem e o que preocupa. A sua resposta fica com a liderança e com o time de Gente; ${person} não lê.`,
  extra: (questions: readonly string[]) =>
    questions.length === 0
      ? ''
      : `\n\nConte também:\n${questions.map((question) => `• ${question}`).join('\n')}`,
  thanks: (day: number) => `Obrigado! Levo isso para a conversa dos ${day} dias.`,
  thanksAgain: 'Anotei também.',
  notYours: 'Esta conversa é com outra pessoa.',
  closed: 'Esta conversa da experiência já foi encerrada. Se quiser falar mais, procure o time de Gente.',
  ready: (person: string, day: number, due: string, url: string) =>
    `A leitura dos ${day} dias de ${person} está pronta, com a seleção lado a lado. Decida até ${shortDate(due)}: <${url}|abrir na Colmeia>.`,
  risk: (person: string, day: number, leader: string, url: string) =>
    `A leitura dos ${day} dias de ${person} aponta risco. Combine o próximo passo com ${leader}: <${url}|abrir na Colmeia>.`,
  overdue: (person: string, day: number, due: string, leader: string, url: string) =>
    `A decisão dos ${day} dias de ${person} venceu em ${shortDate(due)} sem resposta de ${leader}: <${url}|abrir na Colmeia>.`,
  ended: (person: string, day: number, url: string) =>
    `A liderança decidiu encerrar a experiência de ${person} nos ${day} dias. O desligamento segue com Gente: <${url}|abrir na Colmeia>.`,
  offboarded: 'Pessoa desligada.',
}

const checkinOf = (subjectRef: string) => subjectRef.slice(PROBATION_PREFIX.length)

export function createProbationSlackHandler(service: ProbationService): SlackRequestHandler {
  return {
    kind: null,
    prefix: PROBATION_PREFIX,
    async start() {
      throw new Error('probation conversations start from Colmeia')
    },
    reply: (viewer, subjectRef, text) => service.answer(viewer, checkinOf(subjectRef), text),
    async choose() {
      return { status: 'asked', messages: [] }
    },
    update: (subjectRef, notified) => service.threadUpdate(checkinOf(subjectRef), notified),
    awaitingReply: (subjectRef) => service.awaitingReply(checkinOf(subjectRef)),
    failure: () => null,
  }
}
