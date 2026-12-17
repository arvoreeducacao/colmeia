import { describe, expect, it } from 'vitest'
import { answerInputSchema, fillTemplate, PLACEHOLDER, ruleReading } from './journey.ts'
import { journeyDocuments, journeySteps } from './journey-starter.ts'

describe('onboarding journey', () => {
  it('fills the template with the person and the leader', () => {
    expect(fillTemplate(' Oi, {nome}! Fale com {lideranca}. ', { name: 'Rafa', leader: 'Marcos' })).toBe(
      'Oi, Rafa! Fale com Marcos.',
    )
    expect(fillTemplate('Fale com {lideranca}.', { name: 'Rafa', leader: null })).toBe(
      'Fale com sua liderança.',
    )
  })

  it('flags a low score and stays quiet on good answers', () => {
    expect(
      ruleReading({ values: { feeling: 4, clarity: 5, welcome: 4 }, text: null, answeredAt: '' }).concern,
    ).toBe(false)
    const reading = ruleReading({
      values: { feeling: 2, clarity: 4, welcome: 1 },
      text: null,
      answeredAt: '',
    })
    expect(reading.concern).toBe(true)
    expect(reading.summary).toContain('Como você está se sentindo neste começo?')
    expect(reading.summary).toContain('Você se sente parte do time?')
  })

  it('needs every scale answer in range', () => {
    expect(answerInputSchema.safeParse({ values: { feeling: 3, clarity: 3, welcome: 3 } }).success).toBe(true)
    expect(answerInputSchema.safeParse({ values: { feeling: 3, clarity: 3 } }).success).toBe(false)
    expect(answerInputSchema.safeParse({ values: { feeling: 6, clarity: 3, welcome: 3 } }).success).toBe(
      false,
    )
    expect(
      answerInputSchema.safeParse({ values: { feeling: 3, clarity: 3, welcome: 3, extra: 3 } }).success,
    ).toBe(false)
  })

  it('ships templates that wait for Gente before reaching anyone', () => {
    expect(journeyDocuments.some((document) => /primeiro dia/i.test(document.title))).toBe(false)
    expect(
      journeyDocuments.filter((document) => PLACEHOLDER.test(document.body)).map((d) => d.title),
    ).toEqual(['Vídeos de onboarding'])
    const outward = journeySteps.filter((step) => step.action !== 'hand_to_probation')
    expect(outward.every((step) => step.approval === 'people_team' && step.until === false)).toBe(true)
  })
})
