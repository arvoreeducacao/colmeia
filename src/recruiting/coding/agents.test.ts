import { execFileSync, spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { AgentClient, TerminalActivity } from './agent.js'
import {
  agentKeyOf,
  agentStatus,
  CandidateAgents,
  changesCommand,
  countPending,
  isAgentKey,
  summarize,
} from './agents.js'
import type { CandidateAgent, CodingSession, CodingStore } from './store.js'

const session = { id: 'attempt-1', aiCutAt: null } as CodingSession

function memoryStore() {
  const rows: CandidateAgent[] = []
  const events: { kind: string; data: Record<string, unknown> }[] = []
  const store = {
    agents: async () => rows.map((row) => ({ ...row })),
    addAgent: async (_id: string, key: string, name: string) => {
      const row = {
        key,
        name,
        createdAt: '2026-12-22T12:00:00.000Z',
        mergedAt: null,
        closedAt: null,
        hasRecording: false,
      }
      rows.push(row)
      return row
    },
    updateAgent: async (
      _id: string,
      key: string,
      change: { name?: string; mergedAt?: Date; closedAt?: Date },
    ) => {
      const row = rows.find((item) => item.key === key)
      if (!row) return
      if (change.name) row.name = change.name
      if (change.mergedAt) row.mergedAt = change.mergedAt.toISOString()
      if (change.closedAt) row.closedAt = change.closedAt.toISOString()
    },
    addEvent: async (_id: string, kind: string, _actor: string | null, data: Record<string, unknown>) => {
      events.push({ kind, data })
    },
    lastAiCalls: async () => new Map([['main', Date.now() - 1_000]]),
  }
  return { store: store as unknown as CodingStore, events }
}

describe('candidate agents', () => {
  let base: string
  let ended: string[]
  let terminals: TerminalActivity[]
  let agent: AgentClient
  let desk: CandidateAgents
  let events: { kind: string; data: Record<string, unknown> }[]

  const inside = (command: string) =>
    command.replaceAll('/workspace', `${base}/workspace`).replaceAll('/agents/', `${base}/agents/`)
  const write = (file: string, content: string) => writeFileSync(path.join(base, file), content)
  const read = (file: string) => readFileSync(path.join(base, file), 'utf8')

  beforeEach(() => {
    base = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'candidate-agents-')))
    mkdirSync(`${base}/workspace`)
    mkdirSync(`${base}/agents`)
    write('workspace/stock.js', 'one\ntwo\nthree\n')
    execFileSync(
      'bash',
      [
        '-c',
        'git init -q -b main && git config user.name Candidate && git config user.email c@sandbox.invalid && git add -A && git commit -qm start && git tag colmeia-start',
      ],
      { cwd: `${base}/workspace` },
    )
    ended = []
    terminals = []
    agent = {
      exec: async (command: string) => {
        const run = spawnSync('bash', ['-c', inside(command)], { cwd: `${base}/workspace`, encoding: 'utf8' })
        return { exitCode: run.status ?? 1, output: `${run.stdout}${run.stderr}`, timedOut: false }
      },
      terminals: async () => terminals,
      endTerminal: async (key: string) => {
        ended.push(key)
      },
    } as unknown as AgentClient
    const memory = memoryStore()
    events = memory.events
    desk = new CandidateAgents(memory.store, () => new Date())
  })

  afterEach(() => rmSync(base, { recursive: true, force: true }))

  it('opens an agent in its own copy, with what the candidate has not committed yet', async () => {
    write('workspace/stock.js', 'one\ntwo\nthree\nfour\n')
    const row = await desk.create(session, agent, null)
    expect(row).toMatchObject({ key: 'agent-2', name: 'Agente 2' })
    expect(read('agents/agent-2/stock.js')).toContain('four')
    write('agents/agent-2/cases.js', 'case\n')
    expect(existsSync(`${base}/workspace/cases.js`)).toBe(false)
    expect(await desk.list(session, agent)).toMatchObject([
      { key: 'main', name: null, pendingFiles: 0 },
      { key: 'agent-2', name: 'Agente 2', pendingFiles: 1, status: 'idle' },
    ])
    const own = await desk.changes(session, agent, 'agent-2')
    expect(own).toContain('+++ b/cases.js')
    expect(own).not.toContain('four')
    expect(await desk.changes(session, agent, 'main')).toContain('+four')
  })

  it('merges the work of an agent and leaves nothing pending', async () => {
    await desk.create(session, agent, 'Testes extras')
    write('agents/agent-2/cases.js', 'case\nother\n')
    write('workspace/notes.md', 'mine\n')
    expect(await desk.merge(session, agent, 'agent-2')).toEqual({ merged: true, files: 1 })
    expect(read('workspace/cases.js')).toBe('case\nother\n')
    expect(read('workspace/notes.md')).toBe('mine\n')
    const [, merged] = await desk.list(session, agent)
    expect(merged).toMatchObject({ pendingFiles: 0, mergedAt: expect.any(String) })
    expect(events.at(-1)).toEqual({
      kind: 'agent_merge',
      data: { agent: 'agent-2', name: 'Testes extras', files: ['cases.js'], added: 2, removed: 0 },
    })
    expect((await agent.exec('cd /workspace && git diff colmeia-start --name-only', 1)).output).toContain(
      'cases.js',
    )
  })

  it('changes nothing on a conflict, then lets the candidate finish the merge by hand', async () => {
    await desk.create(session, agent, null)
    write('agents/agent-2/stock.js', 'one\nagent\nthree\n')
    write('workspace/stock.js', 'one\nproject\nthree\n')
    expect(await desk.merge(session, agent, 'agent-2')).toEqual({ merged: false, conflicts: ['stock.js'] })
    expect(read('workspace/stock.js')).toBe('one\nproject\nthree\n')
    await agent.exec('cd /workspace && git merge agent/agent-2', 1)
    await expect(desk.create(session, agent, null)).rejects.toMatchObject({ code: 'duplicate' })
    await expect(desk.merge(session, agent, 'agent-2')).rejects.toMatchObject({ code: 'duplicate' })
    expect(read('workspace/stock.js')).toContain('<<<<<<<')
    write('workspace/stock.js', 'one\nboth\nthree\n')
    await agent.exec('cd /workspace && git add -A && git commit -qm resolved', 1)
    expect((await desk.list(session, agent))[1]?.pendingFiles).toBe(0)
  })

  it('closes an agent, ends its terminal and keeps its branch', async () => {
    await desk.create(session, agent, null)
    write('agents/agent-2/draft.js', 'draft\n')
    await desk.close(session, agent, 'agent-2')
    expect(ended).toEqual(['agent-2'])
    expect(existsSync(`${base}/agents/agent-2`)).toBe(false)
    expect((await agent.exec('cd /workspace && git show agent/agent-2:draft.js', 1)).output).toBe('draft\n')
    expect(events.at(-1)).toMatchObject({ kind: 'agent_close', data: { merged: false, added: 1 } })
    await expect(desk.changes(session, agent, 'agent-2')).rejects.toMatchObject({ code: 'not_found' })
    expect(await desk.create(session, agent, null)).toMatchObject({ key: 'agent-3' })
  })

  it('stops at four agents, at a cut AI and while another action runs', async () => {
    await expect(desk.create({ ...session, aiCutAt: 'now' }, agent, null)).rejects.toMatchObject({
      code: 'invalid_state',
    })
    const first = desk.create(session, agent, null)
    await expect(desk.create(session, agent, null)).rejects.toMatchObject({ code: 'invalid_state' })
    await first
    await desk.create(session, agent, null)
    await desk.create(session, agent, null)
    await expect(desk.create(session, agent, null)).rejects.toMatchObject({ code: 'invalid_state' })
  })

  it('does not run the hooks of the candidate repository', async () => {
    write('workspace/.git/hooks/pre-commit', '#!/bin/sh\nexit 1\n')
    execFileSync('chmod', ['+x', `${base}/workspace/.git/hooks/pre-commit`])
    write('workspace/new.js', 'x\n')
    await expect(desk.create(session, agent, null)).resolves.toMatchObject({ key: 'agent-2' })
  })

  it('tells who is working from the last AI call and the terminal', () => {
    const now = 1_000_000
    expect(agentStatus({ now, lastCallAt: null, lastOutputAt: now })).toBe('idle')
    expect(agentStatus({ now, lastCallAt: now - 5_000, lastOutputAt: now - 500 })).toBe('working')
    expect(agentStatus({ now, lastCallAt: now - 5_000, lastOutputAt: now - 9_000 })).toBe('waiting')
    expect(agentStatus({ now, lastCallAt: now - 5_000, lastOutputAt: null })).toBe('waiting')
  })

  it('accepts only its own agent keys', () => {
    expect(isAgentKey('agent-2')).toBe(true)
    for (const bad of ['main', 'agent-2; rm -rf /', '../agent-2', 'agent-', null]) {
      expect(isAgentKey(bad)).toBe(false)
      expect(agentKeyOf(bad)).toBe('main')
    }
  })

  it('reads the counts and the summary git prints', () => {
    expect([...countPending('agent-2 3\nagent-3 0\nnoise\n')]).toEqual([
      ['agent-2', 3],
      ['agent-3', 0],
    ])
    expect(summarize('3\t1\tsrc/a.js\n-\t-\tlogo.png\n')).toEqual({
      files: ['src/a.js', 'logo.png'],
      added: 3,
      removed: 1,
    })
    expect(changesCommand('main')).toContain('base=colmeia-start')
  })
})
