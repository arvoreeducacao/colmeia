import { describe, expect, it } from 'vitest'
import { type Answer, emptyAnswer, type Question } from './api.js'
import { exampleQuestion } from './example-data.js'
import {
  advance,
  answeredCount,
  currentQuestion,
  firstTryPercent,
  hasSelection,
  isFinished,
  judge,
  select,
  startFlow,
  toggleItem,
  toggleZone,
} from './lesson-flow.js'

const question = (id: string): Question => {
  const found = exampleQuestion(id)
  if (!found) throw new Error(id)
  return found
}
const right = (id: string) => ({ correct: true, question: question(id) })
const wrong = (id: string) => ({ correct: false, question: question(id) })
const risky: Answer = { ...emptyAnswer, verdict: 'risky' }

describe('lesson flow', () => {
  it('moves on after a right answer and keeps it for the completion', () => {
    let flow = startFlow(['fake-invoice', 'team-agenda'])
    expect(currentQuestion(flow)).toBe('fake-invoice')
    flow = select(flow, risky)
    flow = judge(flow, right('fake-invoice'))
    expect(judge(flow, right('fake-invoice'))).toBe(flow)
    expect(select(flow, emptyAnswer)).toBe(flow)
    expect(answeredCount(flow)).toBe(1)
    expect(flow.revealed['fake-invoice']).toMatchObject({ answer: 'risky' })
    flow = advance(flow)
    expect(currentQuestion(flow)).toBe('team-agenda')
    expect(flow.selection).toEqual(emptyAnswer)
    expect(flow.answers).toEqual({ 'fake-invoice': risky })
  })

  it('sends a wrong answer to the end and counts only first tries', () => {
    let flow = judge(select(startFlow(['fake-invoice', 'team-agenda']), risky), wrong('fake-invoice'))
    expect(answeredCount(flow)).toBe(0)
    expect(advance(startFlow(['x']))).toEqual(startFlow(['x']))
    flow = advance(flow)
    expect(flow.queue).toEqual(['team-agenda', 'fake-invoice'])
    flow = advance(judge(select(flow, { ...emptyAnswer, option: 1 }), right('team-agenda')))
    flow = advance(judge(select(flow, risky), right('fake-invoice')))
    expect(isFinished(flow)).toBe(true)
    expect(Object.keys(flow.answers)).toEqual(['team-agenda', 'fake-invoice'])
    expect(firstTryPercent(flow)).toBe(50)
    expect(firstTryPercent(startFlow([]))).toBe(0)
    expect(select(flow, risky)).toBe(flow)
  })

  it('knows when each kind of question has an answer to check', () => {
    expect(hasSelection(question('fake-invoice'), emptyAnswer)).toBe(false)
    expect(hasSelection(question('fake-invoice'), risky)).toBe(true)
    expect(hasSelection(question('team-agenda'), { ...emptyAnswer, option: 0 })).toBe(true)
    expect(hasSelection(question('fake-login'), emptyAnswer)).toBe(false)
    expect(hasSelection(question('fake-login'), { ...emptyAnswer, zones: ['url'] })).toBe(true)
    expect(hasSelection(question('inbox-morning'), emptyAnswer)).toBe(true)
  })

  it('toggles zones, one or many, and inbox items', () => {
    const one = toggleZone(toggleZone(emptyAnswer, 'a', false), 'b', false)
    expect(one.zones).toEqual(['b'])
    const many = toggleZone(toggleZone(emptyAnswer, 'a', true), 'b', true)
    expect(many.zones).toEqual(['a', 'b'])
    expect(toggleZone(many, 'a', true).zones).toEqual(['b'])
    const items = toggleItem(toggleItem(emptyAnswer, 'bank'), 'boss')
    expect(items.items).toEqual(['bank', 'boss'])
    expect(toggleItem(items, 'bank').items).toEqual(['boss'])
  })
})
