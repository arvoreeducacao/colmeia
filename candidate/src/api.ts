import type { Locale } from './i18n.js'

export type StepStatus = 'pending' | 'in_call' | 'processing' | 'retry_available' | 'done' | 'failed'

export type CallStep = {
  step: number
  title: string
  personaName: string
  personaRole: string
  schoolName: string
  briefing: string[]
  objective: string
  estimatedMinutes: number
  status: StepStatus
  triesLeft: number
  durationSeconds: number | null
}

export type ExerciseCase = {
  id: string
  kind: 'target' | 'control'
  label: string
  summary: string
  wrong: string | null
  history: { speaker: 'lead' | 'ai'; text: string }[]
  reference: string
}

export type ExerciseTest = {
  testNo: number
  status: 'queued' | 'running' | 'done' | 'failed'
  score: number | null
  linesAdded: number
  linesRemoved: number
  casesDone: number
  delivered: boolean
  result: {
    parts: { goal: number; controls: number; size: number }
    targetsDone: number
    targets: number
    controlsKept: number
    controls: number
    error: string | null
    cases: {
      caseId: string
      kind: 'target' | 'control'
      label: string
      outcome: string
      outcomeLabel: string
      reasons: string[]
      reply: string | null
    }[]
  } | null
}

export type Exercise = {
  title: string
  objective: string
  instructions: string
  sectionTitle: string | null
  content: string
  cases: ExerciseCase[]
  testsLeft: number
  delivered: number | null
  tests: ExerciseTest[]
}

export type Overview = {
  firstName: string
  openingTitle: string
  pitch: string | null
  expiresAt: string
  consented: boolean
  maxCallSeconds: number
  finished: boolean
  exercise: Exercise | null
  steps: CallStep[]
}

export type CallStart = {
  callId: string
  signedUrl: string
  maxCallSeconds: number
  overrides: { agent: { firstMessage: string }; tts: { voiceId: string } }
  customLlmExtraBody: Record<string, string>
}

export class TrialRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly item: string | null = null,
  ) {
    super(`trial request failed: ${status} ${code}`)
  }
}

export function tokenFromPath(pathname: string): string | null {
  const match = pathname.match(/^\/public\/trial\/([A-Za-z0-9_-]{20,})\/?$/)
  return match?.[1] ?? null
}

async function request<T>(token: string, path: string, body?: unknown, keepalive = false): Promise<T> {
  const response = await fetch(`/public/recruiting/trials/${encodeURIComponent(token)}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    keepalive,
  })
  const data = (await response.json().catch(() => ({}))) as { error?: string }
  if (!response.ok) throw new TrialRequestError(response.status, data.error ?? 'unknown')
  return data as T
}

export const trialApi = {
  overview: (token: string) => request<Overview>(token, ''),
  storedData: (token: string) => request<{ stored: boolean }>(token, '/data'),
  erase: async (token: string) => {
    const response = await fetch(`/public/recruiting/trials/${encodeURIComponent(token)}/data`, {
      method: 'DELETE',
    })
    const data = (await response.json().catch(() => ({}))) as { error?: string }
    if (!response.ok) throw new TrialRequestError(response.status, data.error ?? 'unknown')
  },
  consent: (token: string) => request<{ consented: true }>(token, '/consent', {}),
  start: (token: string, step: number) => request<CallStart>(token, `/calls/${step}/start`, {}),
  finish: (
    token: string,
    step: number,
    input: { callId: string; conversationId: string | null },
    keepalive = false,
  ) => request<{ status: string }>(token, `/calls/${step}/finish`, input, keepalive),
  test: (token: string, content: string) =>
    request<{ testNo: number }>(token, '/exercise/tests', { content }),
  deliver: (token: string, testNo: number) =>
    request<{ delivered: number }>(token, `/exercise/tests/${testNo}/deliver`, {}),
}

export type CodingAttempt = {
  status: 'starting' | 'running' | 'grading' | 'done' | 'failed'
  startedAt: string
  restartedAt: string | null
  deadlineAt: string
  submittedAt: string | null
  budgetUsd: number
  spentUsd: number
  failed: boolean
  aiCut: boolean
}

export type TeamMessage = { id: string; authorName: string | null; text: string; createdAt: string }

export type PrepMark = 'welcome' | 'setup' | 'setup_skipped' | 'practice' | 'practice_skipped'

export type PracticeOffer = {
  free: boolean
  minutes: number
  title: string
  brief: string
  budgetUsd: number
  usedMinutes: number | null
}

export type ChallengeStep = {
  position: number
  title: string | null
  minutes: number
  status: 'delivered' | 'opened' | 'waiting'
  seconds: number | null
}

export type CodingOverview = {
  kind: 'coding'
  locale: Locale
  firstName: string
  openingTitle: string
  expiresAt: string
  scheduledAt: string | null
  consented: boolean
  challenge: { title: string; brief: string; durationMinutes: number }
  set: {
    position: number
    total: number
    minutes: number
    budgetUsd: number
    challenges: ChallengeStep[]
  }
  available: boolean
  aiOffAt: string | null
  prep: {
    opensAt: string | null
    howWeWork: string
    sections: { title: string; body: string; links: { title: string; url: string; why: string }[] }[]
    read: string[]
    steps: PrepMark[]
    practice: PracticeOffer | null
  }
  practice: CodingAttempt | null
  installed: InstalledSetup | null
  canPractice: boolean
  attempt: CodingAttempt | null
  workspace: { id: string; model: string | null; testCommand: string | null } | null
  messages: TeamMessage[]
  watching: string[]
  canStart: boolean
  finished: boolean
}

export type InstalledSetup = {
  at: string
  skills: string[]
  claudeMd: boolean
  mcpServers: string[]
  failed: boolean
}

export type SkippedFile = { path: string; reason: 'hidden' | 'binary' | 'too_large' | 'outside' }

export type CandidateSetup = {
  skills: { name: string; description: string | null; files: { path: string; size: number }[] }[]
  claudeMd: string | null
  mcpServers: { name: string; kind: 'npx' | 'uvx' | 'http' | 'sse'; detail: string }[]
  bring: { skills: boolean; claudeMd: boolean; mcpServers: boolean }
  remoteMcp: boolean
  locked: boolean
}

export type WorkspaceFile = { path: string; size: number; mtime?: number }

export type WorkspaceDoc = {
  path: string
  size: number
  mtime: number | null
  content: string | null
  tooLarge: boolean
  binary: boolean
}

export type CandidateAgent = {
  key: string
  name: string | null
  createdAt: string | null
  mergedAt: string | null
  status: 'working' | 'waiting' | 'idle'
  pendingFiles: number
}

export type MergeResult = { merged: true; files: number } | { merged: false; conflicts: string[] }

export type TestRun = { command: string; output: string; timedOut: boolean; passed: number; total: number }

export const LONG_PASTE_CHARS = 40

export const isCodingToken = (token: string) => token.startsWith('c_')

async function codingRequest<T>(token: string, path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`/public/recruiting/coding/${encodeURIComponent(token)}${path}`, {
    ...init,
    headers: init.headers ?? (init.body === undefined ? undefined : { 'content-type': 'application/json' }),
  })
  const data = (await response.json().catch(() => ({}))) as { error?: string; item?: string | null }
  if (!response.ok)
    throw new TrialRequestError(
      response.status,
      data.error ?? (response.status === 413 ? 'too_large' : 'unknown'),
      data.item ?? null,
    )
  return data as T
}

export const codingApi = {
  setup: (token: string) => codingRequest<CandidateSetup>(token, '/setup'),
  sendSkills: (token: string, file: File) =>
    codingRequest<CandidateSetup & { skipped: SkippedFile[] }>(
      token,
      `/setup/zip?name=${encodeURIComponent(file.name.slice(-200))}`,
      { method: 'POST', body: file, headers: { 'content-type': 'application/zip' } },
    ),
  pasteSkill: (token: string, name: string, content: string) =>
    codingRequest<CandidateSetup>(token, '/setup/skills', {
      method: 'POST',
      body: JSON.stringify({ name: name.trim() || null, content }),
    }),
  removeSkill: (token: string, name: string) =>
    codingRequest<CandidateSetup>(token, `/setup/skills/${encodeURIComponent(name)}`, { method: 'DELETE' }),
  addMcpServers: (token: string, content: string) =>
    codingRequest<CandidateSetup>(token, '/setup/mcp', {
      method: 'POST',
      body: JSON.stringify({ content }),
    }),
  removeMcpServer: (token: string, name: string) =>
    codingRequest<CandidateSetup>(token, `/setup/mcp/${encodeURIComponent(name)}`, { method: 'DELETE' }),
  saveClaudeMd: (token: string, content: string) =>
    codingRequest<CandidateSetup>(token, '/setup/claude-md', {
      method: 'PUT',
      body: JSON.stringify({ content }),
    }),
  overview: (token: string) => codingRequest<CodingOverview>(token, ''),
  consent: (token: string) =>
    codingRequest<{ consented: true }>(token, '/consent', { method: 'POST', body: '{}' }),
  readSection: (token: string, section: string, read: boolean) =>
    codingRequest<{ read: string[] }>(token, '/prep', {
      method: 'PUT',
      body: JSON.stringify({ section, read }),
    }),
  markStep: (token: string, mark: PrepMark) =>
    codingRequest<{ steps: PrepMark[] }>(token, '/prep/steps', {
      method: 'PUT',
      body: JSON.stringify({ mark }),
    }),
  start: (token: string) =>
    codingRequest<{ attempt: CodingAttempt }>(token, '/start', { method: 'POST', body: '{}' }),
  practice: (token: string) =>
    codingRequest<{ attempt: CodingAttempt }>(token, '/practice', { method: 'POST', body: '{}' }),
  endPractice: (token: string) =>
    codingRequest<{ attempt: CodingAttempt }>(token, '/practice/end', { method: 'POST', body: '{}' }),
  submit: (token: string) =>
    codingRequest<{ attempt: CodingAttempt }>(token, '/submit', { method: 'POST', body: '{}' }),
  files: (token: string) => codingRequest<{ files: WorkspaceFile[] }>(token, '/files'),
  read: (token: string, path: string) =>
    codingRequest<WorkspaceDoc>(token, `/file?path=${encodeURIComponent(path)}`),
  rawUrl: (token: string, path: string, options: { version?: number | null; download?: boolean } = {}) =>
    `/public/recruiting/coding/${encodeURIComponent(token)}/raw?path=${encodeURIComponent(path)}${options.version ? `&v=${options.version}` : ''}${options.download ? '&download=1' : ''}`,
  changes: (token: string, agent = 'main') =>
    codingRequest<{ diff: string }>(token, `/changes?agent=${encodeURIComponent(agent)}`),
  agents: (token: string) => codingRequest<{ agents: CandidateAgent[]; max: number }>(token, '/agents'),
  openAgent: (token: string) =>
    codingRequest<{ key: string }>(token, '/agents', { method: 'POST', body: '{}' }),
  renameAgent: (token: string, key: string, name: string) =>
    codingRequest<{ renamed: true }>(token, `/agents/${key}`, {
      method: 'PATCH',
      body: JSON.stringify({ name }),
    }),
  mergeAgent: (token: string, key: string) =>
    codingRequest<MergeResult>(token, `/agents/${key}/merge`, { method: 'POST', body: '{}' }),
  closeAgent: (token: string, key: string) =>
    codingRequest<{ closed: true }>(token, `/agents/${key}`, { method: 'DELETE' }),
  test: (token: string) => codingRequest<TestRun>(token, '/tests', { method: 'POST', body: '{}' }),
  event: (token: string, event: { kind: 'file_open'; path: string } | { kind: 'browse'; address: string }) =>
    codingRequest<unknown>(token, '/events', { method: 'POST', body: JSON.stringify(event) }),
  save: (token: string, path: string, content: string) =>
    codingRequest<{ saved: true }>(token, `/file?path=${encodeURIComponent(path)}`, {
      method: 'PUT',
      body: JSON.stringify({ content }),
    }),
  paste: (token: string, source: 'editor' | 'terminal', path: string | null, chars: number) =>
    codingRequest<{ logged: true }>(token, '/paste', {
      method: 'POST',
      body: JSON.stringify({ source, path, chars }),
    }),
  terminalUrl: (token: string, origin: string, agent = 'main') =>
    `${origin.replace(/^http/, 'ws')}/public/recruiting/coding/${encodeURIComponent(token)}/terminal?agent=${agent}`,
  browserUrl: (token: string, origin: string) =>
    `${origin.replace(/^http/, 'ws')}/public/recruiting/coding/${encodeURIComponent(token)}/browser`,
}
