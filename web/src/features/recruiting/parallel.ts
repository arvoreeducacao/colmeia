import type { AttemptAgent, ChangeSummary, CodingAttempt } from './api/schemas.js'
import { MAIN_AGENT, type Turn } from './turns.js'

const MINUTE = 60_000
const TURN_LEAD_MS = 5_000
const MAX_MINUTES = 240

export const minuteKinds = ['reading', 'writing', 'ai', 'paste', 'submit'] as const
export type MinuteKind = (typeof minuteKinds)[number]

export function attemptWindow(
  attempt: Pick<CodingAttempt, 'startedAt' | 'submittedAt' | 'finishedAt' | 'deadlineAt'>,
  now: Date,
) {
  const start = Date.parse(attempt.startedAt)
  const end = Math.min(
    Date.parse(attempt.submittedAt ?? attempt.finishedAt ?? attempt.deadlineAt),
    now.getTime(),
  )
  return { start, end: Math.max(start, end) }
}

export function minuteStrip(
  attempt: Pick<
    CodingAttempt,
    'startedAt' | 'submittedAt' | 'finishedAt' | 'deadlineAt' | 'saves' | 'pastes'
  >,
  asked: readonly string[],
  now: Date,
): MinuteKind[] {
  const { start, end } = attemptWindow(attempt, now)
  const length = Math.min(MAX_MINUTES, Math.max(1, Math.ceil((end - start) / MINUTE)))
  const strip: MinuteKind[] = Array.from({ length }, () => 'reading')
  const put = (at: string, kind: MinuteKind) => {
    const index = Math.min(length - 1, Math.max(0, Math.floor((Date.parse(at) - start) / MINUTE)))
    if (minuteKinds.indexOf(kind) > minuteKinds.indexOf(strip[index] ?? 'reading')) strip[index] = kind
  }
  for (const at of attempt.saves) put(at, 'writing')
  for (const at of asked) put(at, 'ai')
  for (const paste of attempt.pastes) put(paste.createdAt, 'paste')
  if (attempt.submittedAt) put(attempt.submittedAt, 'submit')
  return strip
}

type Span = { start: number; end: number }
export type Lane = {
  key: string
  openedAt: number
  until: number
  spans: Span[]
  workingMs: number
  waitingMs: number
  prompts: number
  costUsd: number
}
export type Parallelism = { start: number; end: number; lanes: Lane[]; peak: number; overlapMs: number }

function spansOf(turns: readonly Turn[], from: number, end: number): Span[] {
  const spans: Span[] = []
  for (const turn of [...turns].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))) {
    const start = Math.min(end, Math.max(from, Date.parse(turn.at) - TURN_LEAD_MS))
    const stop = Math.min(end, Math.max(start, Date.parse(turn.endAt)))
    const last = spans.at(-1)
    if (last && start <= last.end) last.end = Math.max(last.end, stop)
    else spans.push({ start, end: stop })
  }
  return spans
}

const total = (spans: readonly Span[]) => spans.reduce((sum, span) => sum + span.end - span.start, 0)

export function parallelism(
  attempt: Pick<CodingAttempt, 'startedAt' | 'submittedAt' | 'finishedAt' | 'deadlineAt' | 'agents'>,
  turns: readonly Turn[],
  now: Date,
): Parallelism {
  const { start, end } = attemptWindow(attempt, now)
  const agents = [
    { key: MAIN_AGENT, openedAt: start, closedAt: null as number | null },
    ...attempt.agents.map((agent) => ({
      key: agent.key,
      openedAt: Math.max(start, Date.parse(agent.createdAt)),
      closedAt: agent.closedAt ? Date.parse(agent.closedAt) : null,
    })),
  ]
  const lanes = agents.map(({ key, openedAt, closedAt }): Lane => {
    const own = turns.filter((turn) => turn.agent === key)
    const until = Math.min(end, closedAt ?? end)
    const spans = spansOf(own, openedAt, end)
    const workingMs = total(spans)
    const first = spans[0]?.start ?? until
    return {
      key,
      openedAt,
      until,
      spans,
      workingMs,
      waitingMs: Math.max(0, until - first - workingMs),
      prompts: own.length,
      costUsd: own.reduce((sum, turn) => sum + turn.costUsd, 0),
    }
  })
  const edges = lanes
    .flatMap((lane) =>
      lane.spans.flatMap((span) => [
        { at: span.start, step: 1 },
        { at: span.end, step: -1 },
      ]),
    )
    .sort((a, b) => a.at - b.at || a.step - b.step)
  let running = 0
  let peak = 0
  let overlapMs = 0
  let before = start
  for (const edge of edges) {
    if (running >= 2) overlapMs += edge.at - before
    running += edge.step
    peak = Math.max(peak, running)
    before = edge.at
  }
  return { start, end, lanes, peak, overlapMs }
}

export function producedBy(agent: Pick<AttemptAgent, 'changes'>) {
  const parts = [agent.changes?.merged, agent.changes?.pending].filter((part): part is ChangeSummary =>
    Boolean(part),
  )
  if (!parts.length) return null
  return {
    files: new Set(parts.flatMap((part) => part.files)).size,
    added: parts.reduce((sum, part) => sum + part.added, 0),
    removed: parts.reduce((sum, part) => sum + part.removed, 0),
  }
}

export function trapsFound(attempt: Pick<CodingAttempt, 'traps' | 'reviews'>): number | null {
  if (!attempt.traps.length || !attempt.reviews.length) return null
  return attempt.traps.filter((trap) =>
    attempt.reviews.some((review) => review.traps.some((item) => item.label === trap.label && item.caught)),
  ).length
}
