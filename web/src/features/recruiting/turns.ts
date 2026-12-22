import type { CodingAiCall } from './api/schemas.js'

export const MAIN_AGENT = 'main'

export type Turn = {
  id: string
  at: string
  endAt: string
  agent: string
  prompt: string
  response: string | null
  tools: string[]
  costUsd: number
  steps: number
  failed: number
}

type CallKind = 'person' | 'step' | 'internal'

const internalPatterns = [
  /^\s*<session>/i,
  /write (?:a|the) (?:\d+-\d+ word )?title/i,
  /predominant language/i,
  /new conversation topic/i,
  /<policy_spec>/i,
  /command prefix/i,
  /extract any file paths/i,
  /create a detailed summary of the conversation/i,
  /^\s*quota\s*$/i,
  /^\s*warmup\s*$/i,
  /^\s*base directory for this skill:/i,
  /^\s*<system-reminder>/i,
  /^\s*caveat: the messages below were generated/i,
]

export function callKind(call: Pick<CodingAiCall, 'prompt'>): CallKind {
  const prompt = call.prompt?.trim() ?? ''
  if (!prompt) return 'internal'
  if (/^(?:\[\d+ tool result\(s\)\]|Tool loaded\.)$/.test(prompt)) return 'step'
  return internalPatterns.some((pattern) => pattern.test(prompt)) ? 'internal' : 'person'
}

export function groupTurns(calls: readonly CodingAiCall[]): { turns: Turn[]; internal: CodingAiCall[] } {
  const ordered = [...calls].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
  const turns: Turn[] = []
  const internal: CodingAiCall[] = []
  const open = new Map<string, Turn>()
  for (const call of ordered) {
    const kind = callKind(call)
    if (kind === 'person') {
      const turn: Turn = {
        id: call.id,
        at: call.createdAt,
        endAt: call.createdAt,
        agent: call.agent,
        prompt: call.prompt?.trim() ?? '',
        response: null,
        tools: [],
        costUsd: 0,
        steps: 0,
        failed: 0,
      }
      open.set(call.agent, turn)
      turns.push(turn)
    }
    const turn = kind === 'internal' ? undefined : open.get(call.agent)
    if (!turn) {
      internal.push(call)
      continue
    }
    turn.steps += 1
    turn.endAt = call.createdAt
    turn.costUsd += call.costUsd
    if (call.status >= 400) turn.failed += 1
    for (const tool of call.tools) if (!turn.tools.includes(tool)) turn.tools.push(tool)
    if (call.response?.trim()) turn.response = call.response
  }
  return { turns, internal }
}
