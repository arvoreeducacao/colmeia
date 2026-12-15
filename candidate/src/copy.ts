import type { CallStep, StepStatus } from './api.js'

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
