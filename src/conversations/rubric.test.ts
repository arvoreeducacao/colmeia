import { describe, expect, it } from 'vitest'
import { normalizeWeights } from './reader.js'
import { partScore, rubricDefinitionSchema, starterRubric } from './rubric.js'

describe('leadership rubric', () => {
  it('accepts the starter rubric', () => {
    expect(rubricDefinitionSchema.parse(starterRubric)).toEqual(starterRubric)
  })

  it('refuses a part whose weights do not add up to 100', () => {
    const broken = structuredClone(starterRubric)
    broken.parts.one_on_one.criteria[0] = { ...broken.parts.one_on_one.criteria[0], weight: 5 } as never
    expect(rubricDefinitionSchema.safeParse(broken).success).toBe(false)
  })

  it('scores a meeting from 0 to 10 by the weights of the criteria it was checked on', () => {
    const results = [
      { key: 'result', met: true },
      { key: 'agreement', met: false },
      { key: 'attention', met: true },
      { key: 'agenda', met: false },
    ]
    expect(partScore(starterRubric, 'one_on_one', results)).toBe(4.5)
    expect(partScore(starterRubric, 'one_on_one', [{ key: 'agreement', met: true }])).toBe(10)
    expect(partScore(starterRubric, 'one_on_one', [{ key: 'unknown', met: true }])).toBeNull()
  })

  it('scales drafted weights so each part adds up to 100', () => {
    const weights = normalizeWeights([{ weight: 1 }, { weight: 1 }, { weight: 1 }]).map((item) => item.weight)
    expect(weights.reduce((sum, weight) => sum + weight, 0)).toBe(100)
    expect(Math.min(...weights)).toBeGreaterThanOrEqual(33)
  })
})
