import type { Stage } from '../flows/types.js'
import type { Application, ApplicationEvent, CandidateMessage, Opening, Trial } from './types.js'

export type TimelineKind =
  'applied' | 'screening' | 'assessment' | 'trial' | 'messages' | 'interview' | 'moved' | 'rejected' | 'hired'

export type TimelineTab = 'form' | 'screening' | 'assessment' | 'trial' | 'messages' | 'interview'

export type TimelineItem = {
  id: string
  kind: TimelineKind
  at: string
  stage: string | null
  passed: boolean | null
  score: number | null
  met: number | null
  total: number | null
  count: number | null
  channel: CandidateMessage['channel'] | null
  durationSeconds: number | null
  people: string[]
  target: { tab: TimelineTab; id: string | null } | null
}

export type TimelineInterview = {
  id: string
  stageKey: string
  startsAt: string
  interviewers: string[]
  durationSeconds: number | null
  criteria: { evidence: 'shown' | 'not_shown' | 'unclear' }[]
}

const blank = {
  stage: null,
  passed: null,
  score: null,
  met: null,
  total: null,
  count: null,
  channel: null,
  durationSeconds: null,
  people: [],
  target: null,
} satisfies Omit<TimelineItem, 'id' | 'kind' | 'at'>

function dayOf(at: string, offsetMinutes: number): string {
  return new Date(Date.parse(at) + offsetMinutes * 60_000).toISOString().slice(0, 10)
}

export const IMPORTED_SOURCE = 'import'

export function timelineOf(input: {
  opening: Opening
  application: Application
  events: readonly ApplicationEvent[]
  messages: readonly Pick<CandidateMessage, 'channel' | 'sentAt'>[]
  trials: readonly Trial[]
  interviews: readonly TimelineInterview[]
  actors: ReadonlyMap<string, string>
  offsetMinutes: number
  now: Date
}): TimelineItem[] {
  const { opening, application } = input
  const stageName = (key: unknown) =>
    opening.stages.find((stage: Stage) => stage.key === key)?.name ?? (typeof key === 'string' ? key : null)
  const assessment = opening.stages.find((stage) => stage.minScore !== null && !stage.trial)
  const items: TimelineItem[] = []
  if (application.source !== IMPORTED_SOURCE)
    items.push({
      ...blank,
      id: `applied:${application.id}`,
      kind: 'applied',
      at: application.createdAt,
      target: { tab: 'form', id: null },
    })
  for (const event of input.events) {
    if (event.type === 'screened') {
      const passed = typeof event.data.passed === 'boolean' ? event.data.passed : null
      items.push({
        ...blank,
        id: `screening:${event.id}`,
        kind: 'screening',
        at: event.occurredAt,
        stage: stageName(opening.stages[0]?.key),
        passed: typeof event.data.score === 'number' ? true : passed,
        target: { tab: 'screening', id: null },
      })
      if (typeof event.data.score === 'number') {
        const criteria = application.screening?.assessment.criteria ?? []
        items.push({
          ...blank,
          id: `assessment:${event.id}`,
          kind: 'assessment',
          at: event.occurredAt,
          stage: assessment?.name ?? null,
          passed,
          score: event.data.score,
          met: criteria.length > 0 ? criteria.filter((criterion) => criterion.met).length : null,
          total: criteria.length > 0 ? criteria.length : null,
          target: { tab: 'assessment', id: null },
        })
      }
    }
    if (event.type === 'moved' || event.type === 'rejected' || event.type === 'hired') {
      const kind = event.type
      items.push({
        ...blank,
        id: `${kind}:${event.id}`,
        kind,
        at: event.occurredAt,
        stage: stageName(kind === 'moved' ? event.data.to : (event.data.stage ?? application.rejectedStage)),
        people: event.actorId ? [input.actors.get(event.actorId) ?? ''].filter(Boolean) : [],
      })
    }
  }
  for (const trial of input.trials) {
    if (trial.status !== 'done' && trial.status !== 'failed') continue
    items.push({
      ...blank,
      id: `trial:${trial.id}`,
      kind: 'trial',
      at: trial.completedAt ?? trial.invitedAt,
      stage: stageName(trial.stage),
      passed: trial.status === 'done',
      score: trial.score,
      target: { tab: 'trial', id: trial.id },
    })
  }
  const days = new Map<string, { at: string; count: number; channel: CandidateMessage['channel'] }>()
  for (const message of input.messages) {
    const key = `${message.channel}:${dayOf(message.sentAt, input.offsetMinutes)}`
    const day = days.get(key) ?? { at: message.sentAt, count: 0, channel: message.channel }
    day.count++
    if (message.sentAt > day.at) day.at = message.sentAt
    days.set(key, day)
  }
  for (const [key, day] of days) {
    items.push({
      ...blank,
      id: `messages:${key}`,
      kind: 'messages',
      at: day.at,
      count: day.count,
      channel: day.channel,
      target: { tab: 'messages', id: null },
    })
  }
  for (const interview of input.interviews) {
    if (Date.parse(interview.startsAt) > input.now.getTime()) continue
    const shown = interview.criteria.filter((criterion) => criterion.evidence === 'shown').length
    items.push({
      ...blank,
      id: `interview:${interview.id}`,
      kind: 'interview',
      at: interview.startsAt,
      stage: stageName(interview.stageKey),
      met: interview.criteria.length > 0 ? shown : null,
      total: interview.criteria.length > 0 ? interview.criteria.length : null,
      durationSeconds: interview.durationSeconds,
      people: interview.interviewers,
      target: { tab: 'interview', id: interview.id },
    })
  }
  return items.sort((a, b) => b.at.localeCompare(a.at) || a.id.localeCompare(b.id))
}
