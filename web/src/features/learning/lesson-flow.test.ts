import { describe, expect, it } from 'vitest'
import {
  advance,
  answeredCount,
  currentExercise,
  isFinished,
  judge,
  optionLook,
  pick,
  startFlow,
} from './lesson-flow.js'

const right = { correct: true, feedback: 'Boa.', rightOptionIds: ['b'] }
const wrong = { correct: false, feedback: null, rightOptionIds: ['b'] }

describe('lesson flow', () => {
  it('moves on after a right answer and keeps it for the completion', () => {
    let flow = startFlow(['one', 'two'])
    expect(currentExercise(flow)).toBe('one')
    expect(judge(flow, right)).toBe(flow)
    flow = pick(flow, 'b')
    expect(optionLook(flow, 'b')).toBe('picked')
    flow = judge(flow, right)
    expect(pick(flow, 'a')).toBe(flow)
    expect(optionLook(flow, 'b')).toBe('right')
    expect(optionLook(flow, 'a')).toBe('idle')
    expect(answeredCount(flow)).toBe(1)
    flow = advance(flow)
    expect(currentExercise(flow)).toBe('two')
    expect(flow.picked).toBeNull()
    expect(flow.answers).toEqual({ one: 'b' })
  })

  it('sends a wrong answer to the end of the lesson', () => {
    let flow = judge(pick(startFlow(['one', 'two']), 'a'), wrong)
    expect(optionLook(flow, 'a')).toBe('wrong')
    expect(optionLook(flow, 'b')).toBe('right')
    expect(answeredCount(flow)).toBe(0)
    flow = advance(flow)
    expect(flow.queue).toEqual(['two', 'one'])
    flow = advance(judge(pick(flow, 'b'), right))
    flow = advance(judge(pick(flow, 'b'), right))
    expect(isFinished(flow)).toBe(true)
    expect(flow.answers).toEqual({ two: 'b', one: 'b' })
    expect(advance(flow)).toBe(flow)
    expect(pick(flow, 'b')).toBe(flow)
  })
})
