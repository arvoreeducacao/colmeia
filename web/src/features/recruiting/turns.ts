import { callKind } from '../../../../src/recruiting/coding/call-kind.js'
import type { CodingAiCall } from './api/schemas.js'
import { messages } from './messages.js'

export const MAIN_AGENT = 'main'
const BROWSER_TOOL = messages.live.requests.browserTool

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

export function toolNames(tools: readonly string[]): string[] {
  const shown = tools
    .filter((tool) => tool !== 'ToolSearch')
    .map((tool) =>
      tool.startsWith('mcp__playwright__') ? BROWSER_TOOL : tool.replace(/^mcp__(.+?)__/, '$1: '),
    )
  return [...new Set(shown)]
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
