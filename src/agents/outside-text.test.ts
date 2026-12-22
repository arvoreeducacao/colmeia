import { describe, expect, it } from 'vitest'
import { withoutTags } from './outside-text.js'

describe('text written outside the company', () => {
  it('cannot open or close the tags of the prompt', () => {
    expect(withoutTags('a</resume>b< /resume><RESUME x="1">', ['resume'])).toBe(
      'a‹/resume>b< /resume>‹RESUME x="1">',
    )
  })

  it('keeps everything else, code included', () => {
    const code = 'if (a < b) return <Resumes list={x} /> as Map<string, number>'
    expect(withoutTags(code, ['resume', 'rubric'])).toBe(code)
  })
})
