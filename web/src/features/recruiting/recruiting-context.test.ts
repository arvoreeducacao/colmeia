import { describe, expect, it } from 'vitest'
import { defaultRecruitingSource, usesExampleData } from './recruiting-context.js'

describe('recruiting data source', () => {
  it('reads the recruiting api in a build unless example data is asked for', () => {
    expect(usesExampleData(undefined, false)).toBe(false)
    expect(usesExampleData('live', false)).toBe(false)
    expect(usesExampleData('example', false)).toBe(true)
  })

  it('uses example data in dev unless the api is asked for', () => {
    expect(usesExampleData(undefined, true)).toBe(true)
    expect(usesExampleData('example', true)).toBe(true)
    expect(usesExampleData('live', true)).toBe(false)
  })

  it('marks only the example source as example data', () => {
    expect(defaultRecruitingSource(undefined, false).example).toBe(false)
    expect(defaultRecruitingSource(undefined, true).example).toBe(true)
  })
})
