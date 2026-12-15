import { type Answer, emptyAnswer, type Question, type Verdict } from './api.js'

export type LessonFlow = {
  queue: string[]
  answers: Record<string, Answer>
  revealed: Record<string, Question>
  selection: Answer
  verdict: Verdict | null
  total: number
  attempted: string[]
  firstTry: string[]
}

export function startFlow(questionIds: readonly string[]): LessonFlow {
  return {
    queue: [...questionIds],
    answers: {},
    revealed: {},
    selection: emptyAnswer,
    verdict: null,
    total: questionIds.length,
    attempted: [],
    firstTry: [],
  }
}

export function currentQuestion(flow: LessonFlow): string | null {
  return flow.queue[0] ?? null
}

export function select(flow: LessonFlow, selection: Answer): LessonFlow {
  if (flow.verdict || flow.queue.length === 0) return flow
  return { ...flow, selection }
}

export function hasSelection(question: Question, selection: Answer): boolean {
  switch (question.kind) {
    case 'judge':
      return selection.verdict !== null
    case 'choice':
    case 'chat':
      return selection.option !== null
    case 'spot':
      return selection.zones.length > 0
    case 'challenge':
      return true
  }
}

export function judge(flow: LessonFlow, verdict: Verdict): LessonFlow {
  const questionId = currentQuestion(flow)
  if (!questionId || flow.verdict) return flow
  const firstAttempt = !flow.attempted.includes(questionId)
  return {
    ...flow,
    verdict,
    answers: verdict.correct ? { ...flow.answers, [questionId]: flow.selection } : flow.answers,
    revealed: { ...flow.revealed, [questionId]: verdict.question },
    attempted: firstAttempt ? [...flow.attempted, questionId] : flow.attempted,
    firstTry: verdict.correct && firstAttempt ? [...flow.firstTry, questionId] : flow.firstTry,
  }
}

export function advance(flow: LessonFlow): LessonFlow {
  if (!flow.verdict) return flow
  const [head, ...rest] = flow.queue
  const queue = flow.verdict.correct || head === undefined ? rest : [...rest, head]
  return { ...flow, queue, selection: emptyAnswer, verdict: null }
}

export function answeredCount(flow: LessonFlow): number {
  return Object.keys(flow.answers).length
}

export function isFinished(flow: LessonFlow): boolean {
  return flow.queue.length === 0
}

export function firstTryPercent(flow: LessonFlow): number {
  return flow.total === 0 ? 0 : Math.round((100 * flow.firstTry.length) / flow.total)
}

export function toggleZone(selection: Answer, zone: string, many: boolean): Answer {
  const has = selection.zones.includes(zone)
  if (has) return { ...selection, zones: selection.zones.filter((item) => item !== zone) }
  return { ...selection, zones: many ? [...selection.zones, zone] : [zone] }
}

export function toggleItem(selection: Answer, itemId: string): Answer {
  const has = selection.items.includes(itemId)
  return {
    ...selection,
    items: has ? selection.items.filter((item) => item !== itemId) : [...selection.items, itemId],
  }
}
