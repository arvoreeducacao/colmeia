import { ApiError } from '../../api/fetch-json.js'
import { interpolate } from '../../i18n/format.js'
import { type CodingEvent, extendSteps, type LiveAttempt, maxExtraMinutes } from './api/schemas.js'
import { minutesBetween } from './coding.js'
import { messages } from './messages.js'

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
  if (error instanceof ApiError && error.status === 422) return text.failure.tooMuch
  return text.failure.generic
}

export function screenSource(image: string): string {
  return image.startsWith('data:image/') ? image : `data:image/jpeg;base64,${image}`
}

export function eventLine(
  event: CodingEvent,
  names: Readonly<Record<string, string>>,
  viewerId: string,
): string {
  if (event.kind === 'paste') {
    const chars = Number(event.data.chars ?? 0).toLocaleString('pt-BR')
    const source = event.data.source === 'terminal' ? 'terminal' : 'editor'
    return interpolate(text.timeline.paste[source], { chars })
  }
  const who =
    event.actorId === viewerId
      ? text.timeline.you
      : ((event.actorId ? names[event.actorId] : undefined) ?? text.timeline.someone)
  if (event.kind === 'extend')
    return interpolate(text.timeline.extend, { who, minutes: Number(event.data.minutes ?? 0) })
  return interpolate(text.timeline[event.kind], { who })
}

export function liveStatus(attempt: Pick<LiveAttempt, 'status'>): 'ok' | 'warn' | 'idle' {
  if (attempt.status === 'running') return 'ok'
  if (attempt.status === 'starting' || attempt.status === 'grading') return 'warn'
  return 'idle'
}
