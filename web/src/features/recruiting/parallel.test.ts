import { describe, expect, it } from 'vitest'
import { minuteStrip, parallelism, producedBy, trapsFound } from './parallel.js'
import type { Turn } from './turns.js'

const at = (minute: number) => new Date(Date.UTC(2026, 9, 9, 12, 0, minute * 60)).toISOString()
const now = new Date(at(500))
const attempt = {
  startedAt: at(0),
  submittedAt: at(10),
  finishedAt: at(12),
  deadlineAt: at(60),
  saves: [at(1), at(3), at(4)],
  pastes: [
    {
      kind: 'paste' as const,
      data: { source: 'editor' as const, path: 'a.js', chars: 90 },
      createdAt: at(4.5),
    },
  ],
  agents: [],
}
const turn = (agent: string, from: number, to: number): Turn => ({
  id: `${agent}-${from}`,
  at: at(from),
  endAt: at(to),
  agent,
  prompt: 'x',
  response: null,
  tools: [],
  costUsd: 0.5,
  steps: 1,
  failed: 0,
})

describe('report of an attempt', () => {
  it('names each minute by what matters most in it', () => {
    expect(minuteStrip(attempt, [at(3.2), at(7)], now)).toEqual([
      'reading',
      'writing',
      'reading',
      'ai',
      'paste',
      'reading',
      'reading',
      'ai',
      'reading',
      'submit',
    ])
  })

  it('follows a running attempt until now and never draws more than four hours', () => {
    const running = { ...attempt, submittedAt: null, finishedAt: null, pastes: [], saves: [] }
    expect(minuteStrip(running, [], new Date(at(3)))).toHaveLength(3)
    expect(minuteStrip({ ...running, deadlineAt: at(600) }, [], new Date(at(600)))).toHaveLength(240)
  })

  it('measures how long each agent worked, waited and overlapped', () => {
    const agents = [
      {
        key: 'agent-2',
        name: 'Testes',
        createdAt: at(2),
        mergedAt: null,
        closedAt: at(8),
        hasRecording: false,
        changes: null,
      },
    ]
    const data = parallelism(
      { ...attempt, agents },
      [turn('main', 1, 4), turn('main', 6, 7), turn('agent-2', 3, 5)],
      now,
    )
    expect(data.peak).toBe(2)
    expect(data.overlapMs).toBe(65_000)
    expect(data.lanes).toMatchObject([
      { key: 'main', prompts: 2, costUsd: 1, workingMs: 250_000, waitingMs: 295_000 },
      { key: 'agent-2', prompts: 1, workingMs: 125_000, waitingMs: 180_000 },
    ])
  })

  it('adds what an agent merged to what it left behind', () => {
    const merged = { files: ['a', 'b'], added: 10, removed: 2 }
    const pending = { files: ['b'], added: 1, removed: 1 }
    expect(producedBy({ changes: { merged, pending } })).toEqual({ files: 2, added: 11, removed: 3 })
    expect(producedBy({ changes: null })).toBeNull()
  })

  it('counts the traps any reviewer saw the person catch', () => {
    const traps = [
      { label: 'a', description: null },
      { label: 'b', description: null },
    ]
    const review = {
      reviewerId: crypto.randomUUID(),
      reviewerName: null,
      criteria: [],
      traps: [{ label: 'a', caught: true }],
      comment: null,
      createdAt: at(20),
      updatedAt: at(20),
    }
    expect(trapsFound({ traps, reviews: [review] } as Parameters<typeof trapsFound>[0])).toBe(1)
    expect(trapsFound({ traps, reviews: [] } as Parameters<typeof trapsFound>[0])).toBeNull()
  })
})
