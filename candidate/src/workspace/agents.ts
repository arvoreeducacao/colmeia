import { useCallback, useEffect, useRef, useState } from 'react'
import { type CandidateAgent, codingApi, TrialRequestError } from '../api.js'
import { say } from '../i18n.js'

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

export const agentName = (agent: Pick<CandidateAgent, 'name'>) => agent.name ?? say('Principal', 'Main')

export const fileCount = (count: number) =>
  count === 1 ? say('1 arquivo', '1 file') : say(`${count} arquivos`, `${count} files`)

const failures = (): Record<string, string> => ({
  duplicate: say(
    'Há um conflito aberto no projeto. Resolva antes de abrir ou juntar outro agente.',
    'The project has an open conflict. Solve it before you open or merge another agent.',
  ),
  invalid_state: say(
    'Outra ação com os agentes está em andamento. Espere um pouco e tente de novo.',
    'Another action with the agents is in progress. Wait a moment and try again.',
  ),
  unprocessable: say(
    'Não deu certo agora. Espere o agente terminar o que está fazendo e tente de novo.',
    'That did not work. Wait for the agent to finish and try again.',
  ),
  not_found: say('Este agente já foi fechado.', 'This agent is already closed.'),
  connection: say(
    'Não conseguimos falar com o servidor. Confira a internet e tente de novo.',
    'We could not reach the server. Check your connection and try again.',
  ),
})

export const agentFailure = (error: unknown): string =>
  failures()[error instanceof TrialRequestError ? error.code : 'connection'] ??
  (failures().unprocessable as string)

export const mergedText = (name: string, files: number) =>
  files === 0
    ? say(`“${name}” não tinha nada novo para juntar.`, `“${name}” had nothing new to merge.`)
    : files === 1
      ? say(`1 arquivo de “${name}” entrou no projeto.`, `1 file from “${name}” is now in the project.`)
      : say(
          `${files} arquivos de “${name}” entraram no projeto.`,
          `${files} files from “${name}” are now in the project.`,
        )

export function closeText(agent: CandidateAgent): string {
  const end = say('O terminal e a cópia dele acabam.', 'Its terminal and its copy go away.')
  if (agent.pendingFiles)
    return say(
      `${end} Ele tem ${fileCount(agent.pendingFiles)} fora do projeto. Para guardar, junte antes em Mudanças.`,
      `${end} It has ${fileCount(agent.pendingFiles)} outside the project. To keep them, merge first in Changes.`,
    )
  return agent.mergedAt
    ? say(`${end} O trabalho dele já está no projeto.`, `${end} Its work is already in the project.`)
    : say(`${end} Ele não mudou nada.`, `${end} It did not change anything.`)
}

export function pendingText(agents: CandidateAgent[]): string | null {
  const pending = agents.filter((agent) => agent.pendingFiles > 0)
  const [first] = pending
  if (!first) return null
  return pending.length === 1
    ? say(
        `“${agentName(first)}” tem ${fileCount(first.pendingFiles)} fora do projeto. Só o projeto é entregue.`,
        `“${agentName(first)}” has ${fileCount(first.pendingFiles)} outside the project. Only the project is submitted.`,
      )
    : say(
        `${pending.length} agentes têm mudanças fora do projeto. Só o projeto é entregue.`,
        `${pending.length} agents have changes outside the project. Only the project is submitted.`,
      )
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
