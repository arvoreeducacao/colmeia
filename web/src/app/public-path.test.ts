import { describe, expect, it } from 'vitest'
import { isPublicPath } from './app.js'

describe('public paths', () => {
  it('treats only the careers pages as public while the session loads', () => {
    expect(isPublicPath('/careers')).toBe(true)
    expect(isPublicPath('/careers/sdr/apply')).toBe(true)
    expect(isPublicPath('/careersx')).toBe(false)
    expect(isPublicPath('/me/openings')).toBe(false)
  })
})
