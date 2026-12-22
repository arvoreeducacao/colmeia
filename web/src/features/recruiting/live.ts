import { ApiError } from '../../api/fetch-json.js'
import { interpolate } from '../../i18n/format.js'
import {
  type CodingEvent,
  type CodingRemark,
  extendSteps,
  type LiveAttempt,
  type LiveSession,
  maxExtraMinutes,
} from './api/schemas.js'
import { minutesBetween } from './coding.js'
import { messages } from './messages.js'
import type { Turn } from './turns.js'

const text = messages.live

export const liveRoomPath = (sessionId: string) => `/assessments/coding/live/${encodeURIComponent(sessionId)}`

export const isOpenAttempt = (attempt: Pick<LiveAttempt, 'status'>) =>
  attempt.status === 'starting' || attempt.status === 'running'

export const canEndAttempt = (attempt: Pick<LiveAttempt, 'status'>) => attempt.status === 'running'

export function minutesLeft(attempt: Pick<LiveAttempt, 'deadlineAt'>, now: Date): number {
  return Math.max(0, Math.ceil((Date.parse(attempt.deadlineAt) - now.getTime()) / 60_000))
}

export const totalMinutes = (attempt: Pick<LiveAttempt, 'startedAt' | 'deadlineAt'>) =>
  minutesBetween(attempt.startedAt, attempt.deadlineAt)

export const extraRoom = (attempt: Pick<LiveAttempt, 'extraMinutes'>) =>
  Math.max(0, maxExtraMinutes - attempt.extraMinutes)

export const extendChoices = (attempt: Pick<LiveAttempt, 'extraMinutes'>) =>
  extendSteps.filter((minutes) => minutes <= extraRoom(attempt))

export function liveByTrial(attempts: readonly LiveAttempt[]): Map<string, LiveAttempt> {
  return new Map(
    attempts
      .filter((attempt) => isOpenAttempt(attempt) && !attempt.practice)
      .map((attempt) => [attempt.trialId, attempt]),
  )
}

export function actionFailure(error: unknown): string {
  if (error instanceof ApiError && error.status === 409) return text.failure.closed
  if (error instanceof ApiError && error.status === 422)
    return interpolate(text.failure.tooMuch, { max: maxExtraMinutes })
  return text.failure.generic
}

export function screenSource(image: string): string {
  return image.startsWith('data:image/') ? image : `data:image/jpeg;base64,${image}`
}

type AgentEventKind = keyof typeof text.timeline.agents

export function eventLine(
  event: CodingEvent,
  names: Readonly<Record<string, string>>,
  viewerId: string,
  practice = false,
): string {
  if (event.kind === 'paste') {
    const chars = Number(event.data.chars ?? 0).toLocaleString('pt-BR')
    const source = event.data.source === 'terminal' ? 'terminal' : 'editor'
    return interpolate(text.timeline.paste[source], { chars })
  }
  if (event.kind === 'test_run')
    return interpolate(text.timeline.test_run, {
      passed: Number(event.data.passed ?? 0),
      total: Number(event.data.total ?? 0),
    })
  if (event.kind === 'file_open')
    return interpolate(text.timeline.file_open, { path: String(event.data.path ?? '') })
  if (event.kind === 'browse')
    return interpolate(text.timeline.browse, { address: String(event.data.address ?? '') })
  if (event.kind === 'restart') return text.timeline.restart
  if (event.kind === 'browser_change') return text.timeline.browser_change
  if (event.kind.startsWith('agent_')) {
    const files = Array.isArray(event.data.files) ? event.data.files.length : 0
    const template = text.timeline.agents[event.kind as AgentEventKind]
    return interpolate(template, {
      name: String(event.data.name ?? ''),
      files: files === 1 ? '1 arquivo' : `${files} arquivos`,
    })
  }
  const who =
    event.actorId === viewerId
      ? text.timeline.you
      : ((event.actorId ? names[event.actorId] : undefined) ?? text.timeline.someone)
  if (event.kind === 'extend')
    return interpolate(text.timeline.extend, { who, minutes: Number(event.data.minutes ?? 0) })
  if (event.kind === 'end' && practice) return interpolate(text.timeline.endPractice, { who })
  return interpolate(text.timeline[event.kind as 'cut_ai' | 'end' | 'browser_release'], { who })
}

export const secondsIn = (attempt: Pick<LiveAttempt, 'startedAt'>, now: Date) =>
  Math.max(0, Math.floor((now.getTime() - Date.parse(attempt.startedAt)) / 1000))

export type LiveLogEntry = { event: CodingEvent } | { remark: CodingRemark } | { turn: Turn }

const eventsOf = (events: readonly CodingEvent[], kind: CodingEvent['kind']) =>
  events.filter((event) => event.kind === kind)

export function lastTests(events: readonly CodingEvent[]): { passed: number; total: number } | null {
  const run = eventsOf(events, 'test_run').at(-1)
  if (!run) return null
  return { passed: Number(run.data.passed ?? 0), total: Number(run.data.total ?? 0) }
}

export const pasteCount = (events: readonly CodingEvent[]) => eventsOf(events, 'paste').length

export function openFile(events: readonly CodingEvent[]): string | null {
  const path = eventsOf(events, 'file_open').at(-1)?.data.path
  return typeof path === 'string' ? path : null
}

export function liveLog(
  session: Pick<LiveSession, 'events' | 'remarks'> & { attempt: Pick<LiveAttempt, 'startedAt'> },
  turns: readonly Turn[] = [],
): LiveLogEntry[] {
  const start = Date.parse(session.attempt.startedAt)
  const dated: { at: number; entry: LiveLogEntry }[] = [
    ...turns.map((turn) => ({ at: Date.parse(turn.at), entry: { turn } })),
    ...session.events.map((event) => ({ at: Date.parse(event.createdAt), entry: { event } })),
    ...session.remarks.map((remark) => ({ at: start + remark.atSeconds * 1000, entry: { remark } })),
  ]
  return dated.sort((a, b) => b.at - a.at).map(({ entry }) => entry)
}

export const isTimeUp = (attempt: Pick<LiveAttempt, 'status' | 'deadlineAt'>, now: Date) =>
  attempt.status === 'running' && minutesLeft(attempt, now) === 0

export function attemptStatusLabel(attempt: Pick<LiveAttempt, 'status' | 'practice'>): string {
  return attempt.practice && attempt.status === 'done' ? text.practiceDone : text.status[attempt.status]
}

export function liveStatus(
  attempt: Pick<LiveAttempt, 'status' | 'deadlineAt'>,
  now: Date,
): 'agent' | 'ok' | 'warn' | 'idle' {
  if (isTimeUp(attempt, now)) return 'warn'
  if (attempt.status === 'running') return 'ok'
  if (attempt.status === 'starting' || attempt.status === 'grading') return 'agent'
  return 'idle'
}
