import { RecruitingError } from '../context.js'
import type { AgentClient } from './agent.js'
import type { CandidateAgent, ChangeSummary, CodingSession, CodingStore } from './store.js'

export const MAIN_AGENT = 'main'
export const MAX_AGENTS = 4
export const AGENT_HEADER = 'x-colmeia-agent'
const AGENT_KEY = /^agent-\d{1,3}$/
const ROOT = '/workspace'
const GIT = 'git -c core.hooksPath=/dev/null'
const GIT_TIMEOUT_MS = 60_000
const WORKING_AFTER_OUTPUT_MS = 3_000
const RECENT_CALL_MS = 10 * 60_000

export type AgentStatus = 'working' | 'waiting' | 'idle'

export type AgentView = {
  key: string
  name: string | null
  createdAt: string | null
  mergedAt: string | null
  status: AgentStatus
  pendingFiles: number
}

export type MergeResult = { merged: true; files: number } | { merged: false; conflicts: string[] }

export const isAgentKey = (key: string | null | undefined): key is string =>
  typeof key === 'string' && AGENT_KEY.test(key)

export const agentKeyOf = (header: string | null | undefined): string =>
  isAgentKey(header) ? header : MAIN_AGENT

const worktreeOf = (key: string) => `/agents/${key}`

export function agentStatus(input: {
  now: number
  lastCallAt: number | null
  lastOutputAt: number | null
}): AgentStatus {
  if (input.lastCallAt === null) return 'idle'
  const sinceCall = input.now - input.lastCallAt
  const sinceOutput = input.lastOutputAt === null ? Number.POSITIVE_INFINITY : input.now - input.lastOutputAt
  return sinceOutput < WORKING_AFTER_OUTPUT_MS && sinceCall < RECENT_CALL_MS ? 'working' : 'waiting'
}

const withDraftIndex = (folder: string, base: string, ...diffs: string[]) =>
  [
    `cd ${folder}`,
    'index=$(mktemp)',
    'cp "$(git rev-parse --git-path index)" "$index" 2>/dev/null',
    `base=${base}`,
    'GIT_INDEX_FILE="$index" git add -A >/dev/null 2>&1',
    ...diffs.map((diff) => (diff ? `GIT_INDEX_FILE="$index" git diff --cached ${diff} "$base"` : 'echo')),
    'rm -f "$index"',
  ].join('; ')

const forkPoint = `"$(git merge-base HEAD "$(git -C ${ROOT} rev-parse HEAD)")"`

export const changesCommand = (key: string) =>
  key === MAIN_AGENT
    ? withDraftIndex(ROOT, 'colmeia-start', '--stat', '', '--no-color')
    : withDraftIndex(worktreeOf(key), forkPoint, '--stat', '', '--no-color')

const pendingCommand = (keys: string[]) =>
  keys
    .map(
      (key) =>
        `(${withDraftIndex(worktreeOf(key), forkPoint, '--name-only')}) | grep -c . | sed 's/^/${key} /'`,
    )
    .join('; ')

const summaryCommand = (key: string) => withDraftIndex(worktreeOf(key), forkPoint, '--numstat')

const commitAll = (folder: string, message: string) =>
  `cd ${folder} && git add -A && (git diff --cached --quiet || ${GIT} commit -q -m '${message}')`

export function countPending(output: string): Map<string, number> {
  return new Map(
    [...output.matchAll(/^(agent-\d+) (\d+)$/gm)].map((match) => [match[1] as string, Number(match[2])]),
  )
}

const MAX_NAME_CHARS = 300

export function summarize(numstat: string) {
  const rows = [...numstat.matchAll(/^(\d{1,9}|-)\t(\d{1,9}|-)\t(.+)$/gm)]
  const sum = (index: number) => rows.reduce((total, row) => total + (Number(row[index]) || 0), 0)
  return {
    files: rows.slice(0, 50).map((row) => (row[3] as string).slice(0, MAX_NAME_CHARS)),
    added: sum(1),
    removed: sum(2),
  }
}

export function joinChanges(before: ChangeSummary | null | undefined, after: ChangeSummary): ChangeSummary {
  if (!before) return after
  return {
    files: [...new Set([...before.files, ...after.files])].slice(0, 200),
    added: before.added + after.added,
    removed: before.removed + after.removed,
  }
}

export class CandidateAgents {
  private readonly arranging = new Set<string>()

  constructor(
    private readonly store: CodingStore,
    private readonly now: () => Date,
  ) {}

  async list(session: CodingSession, agent: AgentClient): Promise<AgentView[]> {
    const open = (await this.store.agents(session.id)).filter((row) => !row.closedAt)
    const [calls, terminals, pending] = await Promise.all([
      this.store.lastAiCalls(session.id),
      agent.terminals(),
      open.length
        ? agent.exec(pendingCommand(open.map((row) => row.key)), GIT_TIMEOUT_MS)
        : Promise.resolve({ output: '' }),
    ])
    const counts = countPending(pending.output)
    const now = this.now().getTime()
    const statusOf = (key: string) =>
      agentStatus({
        now,
        lastCallAt: calls.get(key) ?? null,
        lastOutputAt: terminals.find((terminal) => terminal.agent === key)?.lastOutputAt ?? null,
      })
    return [
      {
        key: MAIN_AGENT,
        name: null,
        createdAt: null,
        mergedAt: null,
        status: statusOf(MAIN_AGENT),
        pendingFiles: 0,
      },
      ...open.map(({ key, name, createdAt, mergedAt }) => ({
        key,
        name,
        createdAt,
        mergedAt,
        status: statusOf(key),
        pendingFiles: counts.get(key) ?? 0,
      })),
    ]
  }

  create(session: CodingSession, agent: AgentClient, name: string | null): Promise<CandidateAgent> {
    return this.alone(session, async () => {
      if (session.aiCutAt) throw new RecruitingError('invalid_state', 'the AI is off')
      const rows = await this.store.agents(session.id)
      if (rows.filter((row) => !row.closedAt).length + 1 >= MAX_AGENTS)
        throw new RecruitingError('invalid_state', 'too many agents')
      const number = rows.length + 2
      const key = `agent-${number}`
      await this.settled(agent)
      await this.git(agent, commitAll(ROOT, `Workspace before ${key}`))
      await this.git(agent, `cd ${ROOT} && git worktree add -q -b agent/${key} ${worktreeOf(key)} HEAD`)
      const row = await this.store.addAgent(
        session.id,
        key,
        name ?? `${session.locale === 'en' ? 'Agent' : 'Agente'} ${number}`,
      )
      await this.store.addEvent(session.id, 'agent_open', null, { agent: key, name: row.name })
      return row
    })
  }

  async rename(session: CodingSession, key: string, name: string): Promise<void> {
    const row = await this.openRow(session, key)
    if (row.name === name) return
    await this.store.updateAgent(session.id, key, { name })
    await this.store.addEvent(session.id, 'agent_rename', null, { agent: key, name })
  }

  async changes(session: CodingSession, agent: AgentClient, key: string): Promise<string> {
    if (key !== MAIN_AGENT) await this.openRow(session, key)
    return (await agent.exec(changesCommand(key), GIT_TIMEOUT_MS)).output
  }

  merge(session: CodingSession, agent: AgentClient, key: string): Promise<MergeResult> {
    return this.alone(session, async () => {
      const row = await this.openRow(session, key)
      await this.settled(agent)
      const summary = await this.summary(agent, key)
      await this.git(agent, commitAll(worktreeOf(key), `Work from ${key}`))
      await this.git(agent, commitAll(ROOT, `Workspace before merging ${key}`))
      const merge = await agent.exec(
        `cd ${ROOT} && ${GIT} merge --no-ff --no-edit -m 'Merge ${key}' agent/${key}`,
        GIT_TIMEOUT_MS,
      )
      if (merge.exitCode !== 0) {
        const conflicted = await agent.exec(
          `cd ${ROOT} && git diff --name-only --diff-filter=U`,
          GIT_TIMEOUT_MS,
        )
        await agent.exec(`cd ${ROOT} && git merge --abort`, GIT_TIMEOUT_MS)
        const conflicts = conflicted.output.split('\n').filter((line) => line.trim())
        if (!conflicts.length) throw new RecruitingError('unprocessable', 'the merge failed')
        return { merged: false, conflicts }
      }
      await this.store.updateAgent(session.id, key, {
        mergedAt: this.now(),
        changes: { merged: joinChanges(row.changes?.merged, summary), pending: null },
      })
      await this.store.addEvent(session.id, 'agent_merge', null, { agent: key, name: row.name, ...summary })
      return { merged: true, files: summary.files.length }
    })
  }

  close(session: CodingSession, agent: AgentClient, key: string): Promise<void> {
    return this.alone(session, async () => {
      const row = await this.openRow(session, key)
      const summary = await this.summary(agent, key)
      await agent.endTerminal(key)
      await agent.exec(commitAll(worktreeOf(key), `Work from ${key}`), GIT_TIMEOUT_MS)
      await this.git(agent, `cd ${ROOT} && git worktree remove --force ${worktreeOf(key)}`)
      await this.store.updateAgent(session.id, key, {
        closedAt: this.now(),
        changes: { merged: row.changes?.merged ?? null, pending: summary },
      })
      await this.store.addEvent(session.id, 'agent_close', null, {
        agent: key,
        name: row.name,
        merged: row.mergedAt !== null,
        ...summary,
      })
    })
  }

  async keepChanges(session: CodingSession, agent: AgentClient): Promise<void> {
    for (const row of await this.store.agents(session.id)) {
      if (row.closedAt) continue
      const pending = await this.summary(agent, row.key)
      await this.store.updateAgent(session.id, row.key, {
        changes: { merged: row.changes?.merged ?? null, pending },
      })
    }
  }

  private async alone<T>(session: CodingSession, act: () => Promise<T>): Promise<T> {
    if (this.arranging.has(session.id))
      throw new RecruitingError('invalid_state', 'the agents are being arranged')
    this.arranging.add(session.id)
    try {
      return await act()
    } finally {
      this.arranging.delete(session.id)
    }
  }

  private async openRow(session: CodingSession, key: string): Promise<CandidateAgent> {
    const row = (await this.store.agents(session.id)).find((item) => item.key === key)
    if (!row || row.closedAt) throw new RecruitingError('not_found', 'agent not found')
    return row
  }

  private async settled(agent: AgentClient): Promise<void> {
    const check = await agent.exec(
      `cd ${ROOT} && test ! -e "$(git rev-parse --git-path MERGE_HEAD)" && test -z "$(git ls-files -u)"`,
      GIT_TIMEOUT_MS,
    )
    if (check.exitCode !== 0) throw new RecruitingError('duplicate', 'a merge is still open')
  }

  private async git(agent: AgentClient, command: string): Promise<void> {
    const run = await agent.exec(command, GIT_TIMEOUT_MS)
    if (run.exitCode === 0) return
    console.error('coding agents git failed', run.exitCode, run.timedOut)
    throw new RecruitingError('unprocessable', 'git failed')
  }

  private async summary(agent: AgentClient, key: string) {
    return summarize((await agent.exec(summaryCommand(key), GIT_TIMEOUT_MS)).output)
  }
}
