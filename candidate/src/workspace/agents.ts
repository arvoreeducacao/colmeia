import { useCallback, useEffect, useRef, useState } from 'react'
import { type CandidateAgent, codingApi, TrialRequestError } from '../api.js'

export const MAIN_AGENT = 'main'
const POLL_MS = 4_000

const only: CandidateAgent = {
  key: MAIN_AGENT,
  name: null,
  createdAt: null,
  mergedAt: null,
  status: 'idle',
  pendingFiles: 0,
}

export const agentName = (agent: Pick<CandidateAgent, 'name'>) => agent.name ?? 'Principal'

export const fileCount = (count: number) => (count === 1 ? '1 arquivo' : `${count} arquivos`)

const failures: Record<string, string> = {
  duplicate: 'Há um conflito aberto no projeto. Resolva antes de abrir ou juntar outro agente.',
  invalid_state: 'Outra ação com os agentes está em andamento. Espere um pouco e tente de novo.',
  unprocessable: 'Não deu certo agora. Espere o agente terminar o que está fazendo e tente de novo.',
  not_found: 'Este agente já foi fechado.',
  connection: 'Não conseguimos falar com o servidor. Confira a internet e tente de novo.',
}

export const agentFailure = (error: unknown): string =>
  failures[error instanceof TrialRequestError ? error.code : 'connection'] ??
  (failures.unprocessable as string)

export const mergedText = (name: string, files: number) =>
  files === 0
    ? `“${name}” não tinha nada novo para juntar.`
    : files === 1
      ? `1 arquivo de “${name}” entrou no projeto.`
      : `${files} arquivos de “${name}” entraram no projeto.`

export function closeText(agent: CandidateAgent): string {
  const end = 'O terminal e a cópia dele acabam.'
  if (agent.pendingFiles)
    return `${end} Ele tem ${fileCount(agent.pendingFiles)} fora do projeto. Para guardar, junte antes em Mudanças.`
  return agent.mergedAt ? `${end} O trabalho dele já está no projeto.` : `${end} Ele não mudou nada.`
}

export function pendingText(agents: CandidateAgent[]): string | null {
  const pending = agents.filter((agent) => agent.pendingFiles > 0)
  const [first] = pending
  if (!first) return null
  return pending.length === 1
    ? `“${agentName(first)}” tem ${fileCount(first.pendingFiles)} fora do projeto. Só o projeto é entregue.`
    : `${pending.length} agentes têm mudanças fora do projeto. Só o projeto é entregue.`
}

export type Agents = {
  list: CandidateAgent[]
  max: number
  refresh: () => Promise<void>
}

export function useAgents(token: string): Agents {
  const [state, setState] = useState({ list: [only], max: 4 })
  const alive = useRef(true)
  const refresh = useCallback(async () => {
    const answer = await codingApi.agents(token).catch(() => null)
    if (!alive.current || !answer) return
    const next = { list: answer.agents, max: answer.max }
    setState((before) => (JSON.stringify(before) === JSON.stringify(next) ? before : next))
  }, [token])
  useEffect(() => {
    alive.current = true
    void refresh()
    const timer = setInterval(() => void refresh(), POLL_MS)
    return () => {
      alive.current = false
      clearInterval(timer)
    }
  }, [refresh])
  return { ...state, refresh }
}
