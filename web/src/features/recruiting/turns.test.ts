import { describe, expect, it } from 'vitest'
import { callKind } from '../../../../src/recruiting/coding/call-kind.js'
import type { CodingAiCall } from './api/schemas.js'
import { groupTurns, toolNames } from './turns.js'

const call = (second: number, prompt: string | null, extra: Partial<CodingAiCall> = {}): CodingAiCall => ({
  id: `00000000-0000-4000-8000-${String(second).padStart(12, '0')}`,
  model: 'claude',
  prompt,
  response: null,
  tools: [],
  inputTokens: 0,
  outputTokens: 0,
  costUsd: 0.01,
  status: 200,
  agent: 'main',
  createdAt: new Date(Date.UTC(2026, 9, 9, 12, 0, second)).toISOString(),
  ...extra,
})

describe('turns of the person with the AI', () => {
  it('tells what the person asked from the steps and the calls Claude Code makes alone', () => {
    expect(callKind({ prompt: 'leia o enunciado e veja os dados' })).toBe('person')
    expect(callKind({ prompt: '[2 tool result(s)]' })).toBe('step')
    expect(callKind({ prompt: 'Tool loaded.' })).toBe('step')
    expect(callKind({ prompt: 'Analyze if this message indicates a new conversation topic' })).toBe(
      'internal',
    )
    expect(callKind({ prompt: '<session>x</session> Write the title' })).toBe('internal')
    expect(callKind({ prompt: null })).toBe('internal')
  })

  it('names the tools the way the team reads them', () => {
    const tools = [
      'Read',
      'ToolSearch',
      'mcp__playwright__browser_navigate',
      'mcp__playwright__browser_click',
    ]
    expect(toolNames(tools)).toEqual(['Read', 'navegador'])
  })

  it('puts each step in the request it belongs to, agent by agent', () => {
    const { turns, internal } = groupTurns([
      call(3, '[1 tool result(s)]', { tools: ['Edit', 'Read'], response: 'pronto', status: 500 }),
      call(0, '[1 tool result(s)]'),
      call(1, 'corrija a leitura', { tools: ['Read'] }),
      call(2, 'escreva os testes', { agent: 'agent-2' }),
      call(4, '[1 tool result(s)]', { agent: 'agent-2', response: 'testes escritos' }),
      call(5, '<session>x</session>'),
    ])
    expect(internal).toHaveLength(2)
    expect(turns).toMatchObject([
      {
        agent: 'main',
        prompt: 'corrija a leitura',
        response: 'pronto',
        tools: ['Read', 'Edit'],
        steps: 2,
        failed: 1,
        endAt: '2026-10-09T12:00:03.000Z',
      },
      { agent: 'agent-2', prompt: 'escreva os testes', response: 'testes escritos', steps: 2, failed: 0 },
    ])
    expect(turns[0]?.costUsd).toBeCloseTo(0.02)
  })
})
