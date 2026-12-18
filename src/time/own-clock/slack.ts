import type { HandlerResult, SlackRequestHandler } from '../../slack/door.js'
import type { SlackMessage } from '../../slack/web-api.js'
import { OwnClockError, type OwnClockService, type Receipt } from './service.js'

export const TIME_CLOCK_PREFIX = 'time_clock:'

const statuses = ['not_started', 'working', 'on_break', 'done'] as const
type Status = (typeof statuses)[number]

const duration = (minutes: number) => {
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  if (hours === 0) return `${rest} min`
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`
}

const steps = [
  { ask: 'Registrar a sua entrada agora?', button: 'Registrar entrada', done: 'Entrada registrada' },
  {
    ask: 'Registrar a sua saída para o intervalo agora?',
    button: 'Registrar saída',
    done: 'Saída para o intervalo registrada',
  },
  {
    ask: 'Registrar a sua volta do intervalo agora?',
    button: 'Registrar volta',
    done: 'Volta do intervalo registrada',
  },
  { ask: 'Registrar a sua saída agora?', button: 'Registrar saída', done: 'Saída registrada' },
]

const stepOf = (punches: number) => {
  if (punches < steps.length) return steps[punches] ?? steps[0]
  return punches % 2 === 0
    ? { ...steps[0], ask: 'Você já encerrou o dia. Registrar uma nova entrada?' }
    : (steps[3] ?? steps[0])
}

export const timeClockText = {
  off: 'O ponto pela Colmeia ainda não começou.',
  notRequired: 'Pelo seu contrato você não bate ponto. Se isso mudou, fale com o time de Gente.',
  worked: (minutes: number, expected: number) => {
    if (expected > minutes)
      return `Hoje você trabalhou ${duration(minutes)}. Faltam ${duration(expected - minutes)} para as ${duration(expected)} do dia.`
    return `Hoje você trabalhou ${duration(minutes)}.`
  },
  recorded: (label: string, receipt: Receipt) =>
    `${label} às *${receipt.time}*. Comprovante ${String(receipt.recordNumber).padStart(6, '0')}, código ${receipt.code}.`,
  statusChanged: 'Seu ponto mudou desde esta mensagem. Me escreva de novo para ver a próxima batida.',
  tooSoon: 'Você acabou de bater o ponto. Espere um minuto para bater de novo.',
  monthClosed: 'Este mês já foi fechado para a folha. Para corrigir, fale com o time de Gente.',
  external: 'O ponto é batido no sistema de ponto da empresa, não pela Colmeia.',
  openExternal: 'Abrir o sistema de ponto',
}

function externalMessage(text: string, punchUrl: string | null): SlackMessage {
  if (!punchUrl) return { text }
  return {
    text,
    blocks: [
      { type: 'section', text: { type: 'mrkdwn', text } },
      {
        type: 'actions',
        block_id: 'time_clock_external',
        elements: [
          {
            type: 'button',
            action_id: 'time_clock_external',
            text: { type: 'plain_text', text: timeClockText.openExternal },
            url: punchUrl,
          },
        ],
      },
    ],
  }
}

function askMessage(ref: string, status: Status, punches: number, worked: string | null): SlackMessage {
  const step = stepOf(punches)
  const text = [worked, step.ask].filter(Boolean).join(' ')
  return {
    text,
    blocks: [
      { type: 'section', text: { type: 'mrkdwn', text } },
      {
        type: 'actions',
        block_id: 'time_clock_punch',
        elements: [
          {
            type: 'button',
            action_id: 'time_clock_punch',
            style: 'primary',
            text: { type: 'plain_text', text: step.button },
            value: JSON.stringify({ ref, choice: status }),
          },
        ],
      },
    ],
  }
}

const done: HandlerResult = { status: 'done', forget: true, messages: [] }

export function createTimeClockSlackHandler(
  service: Pick<OwnClockService, 'me' | 'punch'>,
  newRef: () => string = () => crypto.randomUUID(),
): SlackRequestHandler {
  return {
    kind: 'time_clock',
    prefix: TIME_CLOCK_PREFIX,
    async start(viewer) {
      const subjectRef = `${TIME_CLOCK_PREFIX}${newRef()}`
      const me = await service.me(viewer)
      if (!me.enabled || !me.required || !me.today) {
        const text = me.enabled ? timeClockText.notRequired : timeClockText.off
        return { subjectRef, status: 'done', forget: true, messages: [{ text }] }
      }
      const { today } = me
      const worked =
        today.punches.length > 0 ? timeClockText.worked(today.workedMinutes, today.expectedMinutes) : null
      if (me.source !== 'colmeia') {
        const text = [worked, timeClockText.external].filter(Boolean).join(' ')
        return { subjectRef, status: 'done', forget: true, messages: [externalMessage(text, me.punchUrl)] }
      }
      const status = statuses.includes(today.status) ? today.status : 'not_started'
      return {
        subjectRef,
        status: 'asked',
        messages: [askMessage(subjectRef, status, today.punches.length, worked)],
      }
    },
    reply: async () => done,
    async choose(viewer, _subjectRef, choice) {
      const expected = statuses.find((status) => status === choice)
      if (!expected) return done
      const before = await service.me(viewer)
      const punches = before.today?.punches.length ?? 0
      const result = await service.punch(viewer.personId, 'slack', expected)
      if (!result.receipt) return done
      const text = timeClockText.recorded(stepOf(punches).done, result.receipt)
      return { status: 'done', forget: true, messages: [], replace: { text } }
    },
    update: async () => null,
    awaitingReply: async () => false,
    failure(error) {
      if (!(error instanceof OwnClockError)) return null
      if (error.code === 'status_changed') return { text: timeClockText.statusChanged }
      if (error.code === 'too_soon') return { text: timeClockText.tooSoon }
      if (error.code === 'month_closed') return { text: timeClockText.monthClosed }
      if (error.code === 'not_required') return { text: timeClockText.notRequired }
      if (error.code === 'clock_off') return { text: timeClockText.off }
      if (error.code === 'external_clock') return { text: timeClockText.external }
      return null
    },
  }
}
