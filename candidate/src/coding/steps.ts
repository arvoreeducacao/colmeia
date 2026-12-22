import type { PrepMark } from '../api.js'

export type StepId = 'welcome' | 'read' | 'setup' | 'practice' | 'ready'
export type StepStatus = 'done' | 'skipped' | 'partial' | 'todo'
export type PrepStep = { id: StepId; status: StepStatus; optional: boolean; done: number; total: number }

export type PrepFacts = {
  sections: string[]
  read: string[]
  marks: PrepMark[]
  canBring: boolean
  brought: number
  practice: { used: boolean } | null
}

export const settled = (status: StepStatus) => status === 'done' || status === 'skipped'

const optionalStep = (id: 'setup' | 'practice', done: boolean, skipped: boolean): PrepStep => ({
  id,
  status: done ? 'done' : skipped ? 'skipped' : 'todo',
  optional: true,
  done: done || skipped ? 1 : 0,
  total: 1,
})

export function prepSteps({ sections, read, marks, canBring, brought, practice }: PrepFacts): PrepStep[] {
  const has = (mark: PrepMark) => marks.includes(mark)
  const count = sections.filter((title) => read.includes(title)).length
  const before: PrepStep[] = [
    {
      id: 'welcome',
      status: has('welcome') ? 'done' : 'todo',
      optional: false,
      done: has('welcome') ? 1 : 0,
      total: 1,
    },
  ]
  if (sections.length)
    before.push({
      id: 'read',
      status: count === sections.length ? 'done' : count > 0 ? 'partial' : 'todo',
      optional: false,
      done: count,
      total: sections.length,
    })
  if (canBring) before.push(optionalStep('setup', brought > 0, has('setup_skipped') || has('setup')))
  if (practice) before.push(optionalStep('practice', practice.used, has('practice_skipped')))
  const ready = before.every((step) => settled(step.status))
  return [
    ...before,
    { id: 'ready', status: ready ? 'done' : 'todo', optional: false, done: ready ? 1 : 0, total: 1 },
  ]
}

export const firstOpenStep = (steps: PrepStep[]): StepId =>
  steps.find((step) => !settled(step.status))?.id ?? 'ready'

export function neighbor(steps: PrepStep[], id: StepId, offset: 1 | -1): StepId | null {
  return steps[steps.findIndex((step) => step.id === id) + offset]?.id ?? null
}

export function prepPercent(steps: PrepStep[]): number {
  const counted = steps.filter((step) => step.id !== 'ready')
  const total = counted.reduce((sum, step) => sum + step.total, 0)
  return total ? Math.round((counted.reduce((sum, step) => sum + step.done, 0) / total) * 100) : 100
}

export function nextUnread(sections: string[], read: string[], after: string): string | null {
  const start = sections.indexOf(after) + 1
  return (
    [...sections.slice(start), ...sections.slice(0, start)].find((title) => !read.includes(title)) ?? null
  )
}

export type CodingView = { page: 'interview' | 'prep'; step: StepId | null; section: number }

const stepIds: readonly string[] = ['welcome', 'read', 'setup', 'practice', 'ready']

export function viewFromUrl(url: URL): CodingView {
  const step = url.searchParams.get('step')
  const section = Number(url.searchParams.get('section') ?? 1)
  return {
    page: url.searchParams.has('step') ? 'prep' : 'interview',
    step: step && stepIds.includes(step) ? (step as StepId) : null,
    section: Number.isInteger(section) && section > 0 ? section - 1 : 0,
  }
}

export function urlOfView(current: URL, view: CodingView): URL {
  const url = new URL(current)
  url.searchParams.delete('step')
  url.searchParams.delete('section')
  if (view.page === 'prep') {
    url.searchParams.set('step', view.step ?? '')
    if (view.step === 'read' && view.section > 0) url.searchParams.set('section', String(view.section + 1))
  }
  return url
}
