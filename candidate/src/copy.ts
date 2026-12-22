import { type CallStep, type Overview, TrialRequestError } from './api.js'
import { formatLocale, getLocale, say } from './i18n.js'
import type { MicrophoneState } from './use-microphone.js'

export const clock = (seconds: number) => {
  const total = Math.max(0, Math.floor(seconds))
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}

export const deadline = (iso: string) =>
  new Intl.DateTimeFormat(formatLocale(), {
    day: 'numeric',
    month: 'long',
    hour: getLocale() === 'en' ? 'numeric' : '2-digit',
    minute: '2-digit',
    timeZone: 'America/Sao_Paulo',
  }).format(new Date(iso))

export const timeOfDay = (iso: string) =>
  new Intl.DateTimeFormat(formatLocale(), {
    hour: getLocale() === 'en' ? 'numeric' : '2-digit',
    minute: '2-digit',
    timeZone: 'America/Sao_Paulo',
  }).format(new Date(iso))

export const dollars = (amount: number) =>
  new Intl.NumberFormat(formatLocale(), {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
  }).format(amount)

const numbers = ['', 'uma', 'duas', 'três']

export function startTitle({ firstName, steps, exercise }: Overview): string {
  const count = steps.length
  const calls = count === 1 ? 'é uma ligação curta' : `são ${numbers[count] ?? count} ligações curtas`
  return `Oi, ${firstName}. Sua entrevista ${calls}${exercise ? ' e um exercício com a IA' : ''}.`
}

export function doneTitle({ firstName, steps, exercise }: Overview): string {
  if (steps.some((step) => step.status === 'failed')) return `Pronto, ${firstName}. Você terminou esta etapa.`
  const count = steps.length + (exercise ? 1 : 0)
  return count === 1
    ? `Pronto, ${firstName}. A sua ligação chegou para o time.`
    : `Pronto, ${firstName}. As ${numbers[count] ?? count} etapas chegaram para o time.`
}

export const duration = (seconds: number) =>
  [seconds >= 60 ? `${Math.floor(seconds / 60)} min` : '', seconds % 60 ? `${seconds % 60} s` : '']
    .filter(Boolean)
    .join(' ')

export const microphoneText: Record<MicrophoneState, string> = {
  asking: 'Aguardando o acesso ao microfone',
  ready: 'Estamos ouvindo você',
  denied: 'O navegador bloqueou o microfone. Libere o acesso para este site.',
  missing: 'Não achamos um microfone',
  unsupported: 'Este navegador não grava áudio. Use o Chrome, o Safari ou o Edge.',
  failed: 'Não conseguimos testar o microfone',
}

export type Stage =
  | { kind: 'entry' }
  | { kind: 'blocked'; step: CallStep }
  | { kind: 'call'; step: CallStep }
  | { kind: 'exercise' }
  | { kind: 'end' }

export function stageOf(overview: Overview): Stage {
  if (overview.finished) return { kind: 'end' }
  if (!overview.consented) return { kind: 'entry' }
  const open = overview.steps.find((step) => step.status === 'in_call')
  if (open) return { kind: 'blocked', step: open }
  const next = nextStep(overview.steps)
  if (next) return { kind: 'call', step: next }
  if (overview.exercise && overview.exercise.delivered === null) return { kind: 'exercise' }
  return { kind: 'end' }
}

export function nextStep(steps: CallStep[]): CallStep | undefined {
  return steps.find((step) => step.status === 'pending' || step.status === 'retry_available')
}

export const startFailures: Record<string, string> = {
  call_unavailable: 'A ligação está fora do ar agora. Tente de novo em alguns minutos.',
  invalid_state: 'Esta ligação não pode começar agora. Recarregue a página.',
  not_found: 'Este link não vale mais. Fale com o time que te enviou.',
  microphone: 'Não conseguimos usar o seu microfone. Libere o acesso no navegador e tente de novo.',
  connection: 'A ligação não conectou. Confira a internet e tente de novo.',
}

export const eraseCopy = {
  link: 'Apagar meus dados desta etapa',
  title: 'Apagar os dados desta etapa?',
  text: 'Vamos apagar a gravação, a transcrição, os testes do exercício e a nota. Não dá para desfazer nem refazer a etapa por este link. A sua candidatura continua, e o time de Gente fica sabendo que você apagou.',
  confirm: 'Apagar meus dados',
  busy: 'Apagando…',
  cancel: 'Voltar',
  doneTitle: 'Os dados desta etapa foram apagados',
  doneText: 'Para seguir no processo, responda à mensagem que trouxe o link.',
}

export const eraseFailure = (code: string | null) =>
  code === 'invalid_state'
    ? 'Há uma ligação em andamento. Desligue e tente de novo.'
    : 'Não conseguimos apagar agora. Tente de novo em alguns minutos.'

export const remaining = (deadlineIso: string, now: number) => {
  const seconds = Math.max(0, Math.floor((Date.parse(deadlineIso) - now) / 1000))
  const hours = Math.floor(seconds / 3600)
  const rest = clock(seconds % 3600)
  return hours > 0 ? `${hours}:${rest}` : rest
}

export type TimeUnit = { value: number; label: string }

export function timeLeft(at: string, now: number): TimeUnit[] | null {
  const seconds = Math.floor((Date.parse(at) - now) / 1000)
  if (seconds <= 0) return null
  const days = Math.floor(seconds / 86_400)
  const hours = Math.floor((seconds % 86_400) / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const unit = (value: number, pt: [string, string], en: [string, string]): TimeUnit => ({
    value,
    label: value === 1 ? say(pt[0], en[0]) : say(pt[1], en[1]),
  })
  const small = [
    unit(hours, ['hora', 'horas'], ['hour', 'hours']),
    unit(minutes, ['minuto', 'minutos'], ['minute', 'minutes']),
  ]
  return days > 0
    ? [unit(days, ['dia', 'dias'], ['day', 'days']), ...small]
    : [...small, unit(seconds % 60, ['segundo', 'segundos'], ['second', 'seconds'])]
}

export const budgetUsed = (spent: number, budget: number) =>
  budget <= 0 ? 100 : Math.min(100, Math.round((spent / budget) * 100))

export const fileSize = (bytes: number) =>
  bytes < 1024
    ? `${bytes} B`
    : bytes < 1024 * 1024
      ? `${Math.round(bytes / 1024)} KB`
      : `${(bytes / 1024 / 1024).toFixed(1)} MB`

const codingFailures = (): Record<string, string> => ({
  coding_unavailable: say(
    'O ambiente está fora do ar agora. Tente de novo em alguns minutos.',
    'The environment is down right now. Try again in a few minutes.',
  ),
  invalid_state: say(
    'Isso não pode ser feito agora. Recarregue a página.',
    'This is not possible right now. Reload the page.',
  ),
  not_found: linkGone(),
  too_large: say(
    'O arquivo é grande demais para abrir aqui. Use o terminal.',
    'The file is too large to open here. Use the terminal.',
  ),
  unsaved: say(
    'Um arquivo não foi salvo. Confira a internet e tente de novo.',
    'A file was not saved. Check your connection and try again.',
  ),
  connection: say(
    'Não conseguimos falar com o servidor. Confira a internet e tente de novo.',
    'We could not reach the server. Check your connection and try again.',
  ),
})

export const linkGone = () =>
  say(
    'Este link não vale mais. Fale com o time que te enviou.',
    'This link is no longer valid. Contact the team that sent it.',
  )

export const failureOf = (error: unknown): string =>
  codingFailures()[error instanceof TrialRequestError ? error.code : 'connection'] ??
  (codingFailures().connection as string)

const counted = {
  pt: ['um desafio', 'dois desafios', 'três desafios'],
  en: ['one challenge', 'two challenges', 'three challenges'],
}

export const challengeCount = (total: number) =>
  counted[getLocale()][total - 1] ?? say(`${total} desafios`, `${total} challenges`)

export const setPlace = (position: number, total: number) =>
  say(`Desafio ${position + 1} de ${total}`, `Challenge ${position + 1} of ${total}`)

export function watchingText(names: readonly string[]): string {
  const [first = '', second = ''] = names
  if (names.length === 1) return say(`${first} está acompanhando`, `${first} is watching`)
  if (names.length === 2)
    return say(`${first} e ${second} estão acompanhando`, `${first} and ${second} are watching`)
  return say(`${names.length} pessoas estão acompanhando`, `${names.length} people are watching`)
}
