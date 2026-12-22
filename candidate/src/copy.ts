import { type CallStep, type StepStatus, TrialRequestError } from './api.js'

export const clock = (seconds: number) => {
  const total = Math.max(0, Math.floor(seconds))
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}

export const deadline = (iso: string) =>
  new Intl.DateTimeFormat('pt-BR', {
    day: 'numeric',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'America/Sao_Paulo',
  }).format(new Date(iso))

export const stepLabels: Record<StepStatus, string> = {
  pending: 'Não feita',
  in_call: 'Em andamento',
  processing: 'Avaliando',
  retry_available: 'Pode tentar de novo',
  done: 'Feita',
  failed: 'Sem nova tentativa',
}

export const callCount = (count: number) =>
  count === 0 ? 'nenhuma ligação' : count === 1 ? 'uma ligação' : `${count} ligações`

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

export const budgetUsed = (spent: number, budget: number) =>
  budget <= 0 ? 100 : Math.min(100, Math.round((spent / budget) * 100))

export const fileSize = (bytes: number) =>
  bytes < 1024
    ? `${bytes} B`
    : bytes < 1024 * 1024
      ? `${Math.round(bytes / 1024)} KB`
      : `${(bytes / 1024 / 1024).toFixed(1)} MB`

export const codingFailures: Record<string, string> = {
  coding_unavailable: 'O ambiente está fora do ar agora. Tente de novo em alguns minutos.',
  invalid_state: 'Isso não pode ser feito agora. Recarregue a página.',
  not_found: 'Este link não vale mais. Fale com o time que te enviou.',
  too_large: 'O arquivo é grande demais para abrir aqui. Use o terminal.',
  unsaved: 'Um arquivo não foi salvo. Confira a internet e tente de novo.',
  connection: 'Não conseguimos falar com o servidor. Confira a internet e tente de novo.',
}

export const failureOf = (error: unknown): string =>
  codingFailures[error instanceof TrialRequestError ? error.code : 'connection'] ??
  (codingFailures.connection as string)

export const challengeCount = (total: number) =>
  total === 1
    ? 'um desafio'
    : total === 2
      ? 'dois desafios'
      : total === 3
        ? 'três desafios'
        : `${total} desafios`

export const setPlace = (position: number, total: number) => `Desafio ${position + 1} de ${total}`
