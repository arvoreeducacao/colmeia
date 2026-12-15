import type { Verdict } from './api.js'

export type LessonFlow = {
  queue: string[]
  answers: Record<string, string>
  picked: string | null
  verdict: Verdict | null
  total: number
}

export function startFlow(exerciseIds: readonly string[]): LessonFlow {
  return { queue: [...exerciseIds], answers: {}, picked: null, verdict: null, total: exerciseIds.length }
}

export function currentExercise(flow: LessonFlow): string | null {
  return flow.queue[0] ?? null
}

export function pick(flow: LessonFlow, optionId: string): LessonFlow {
  if (flow.verdict || flow.queue.length === 0) return flow
  return { ...flow, picked: optionId }
}

export function judge(flow: LessonFlow, verdict: Verdict): LessonFlow {
  const exerciseId = currentExercise(flow)
  if (!exerciseId || flow.picked === null || flow.verdict) return flow
  const answers = verdict.correct ? { ...flow.answers, [exerciseId]: flow.picked } : flow.answers
  return { ...flow, answers, verdict }
}

export function advance(flow: LessonFlow): LessonFlow {
  if (!flow.verdict) return flow
  const [head, ...rest] = flow.queue
  const queue = flow.verdict.correct || head === undefined ? rest : [...rest, head]
  return { ...flow, queue, picked: null, verdict: null }
}

export function answeredCount(flow: LessonFlow): number {
  return Object.keys(flow.answers).length
}

export function isFinished(flow: LessonFlow): boolean {
  return flow.queue.length === 0
}

export function optionLook(flow: LessonFlow, optionId: string): 'idle' | 'picked' | 'right' | 'wrong' {
  if (flow.verdict) {
    if (flow.verdict.rightOptionIds.includes(optionId)) return 'right'
    if (optionId === flow.picked) return 'wrong'
    return 'idle'
  }
  return optionId === flow.picked ? 'picked' : 'idle'
}
