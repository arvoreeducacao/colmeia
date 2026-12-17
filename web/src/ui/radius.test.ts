import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (file: string) => readFileSync(join(import.meta.dirname, file), 'utf8')

describe('corner radius', () => {
  it.each([
    '../features/learning/learning.css',
    '../features/people/people.css',
    '../shell/shell.css',
    'ai.css',
    'skeleton.css',
  ])('draws corners in %s from the radius tokens, with no 10px corner', (file) => {
    expect(read(file)).not.toMatch(/border-radius:\s*10px/)
  })

  it('keeps the sidebar count and the inline pin as tags, not pills', () => {
    const shell = read('../shell/shell.css')
    expect(shell.slice(shell.indexOf('.sb-nav a .c.is-strong {'))).toMatch(
      /^[^}]*border-radius: var\(--r-tag\);/,
    )
    const learning = read('../features/learning/learning.css')
    expect(learning.slice(learning.indexOf('\n.lr-pin {'))).toMatch(/^[^}]*border-radius: var\(--r-tag\);/)
  })
})
