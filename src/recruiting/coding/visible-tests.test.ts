import { describe, expect, it } from 'vitest'
import { testCounts, visibleCommandOf } from './visible-tests.js'

const starter = (files: Record<string, string>, visibleCommand: string | null = null) => ({
  visibleCommand,
  starterFiles: Object.entries(files).map(([path, content]) => ({ path, content })),
})

describe('the visible tests of a challenge', () => {
  it('uses the command of the challenge, then what the starter files say', () => {
    expect(visibleCommandOf(starter({ 'a.js': '' }, 'make test'))).toBe('make test')
    expect(visibleCommandOf(starter({ 'package.json': '{"scripts":{"test":"node --test"}}' }))).toBe(
      'npm test --silent',
    )
    expect(visibleCommandOf(starter({ 'stock.py': '', 'tests/test_stock.py': '' }))).toBe(
      'python3 -m pytest -q -rA',
    )
    expect(visibleCommandOf(starter({ 'package.json': 'broken', 'src/sum.test.js': '' }))).toBe('node --test')
    expect(visibleCommandOf(starter({ 'orders.py': '', 'README.md': '' }))).toBeNull()
  })

  it('reads the counts of each runner from its last summary', () => {
    expect(testCounts('# pass 9\n# fail 0\nok\n# pass 2\n# fail 1\n', 1)).toEqual({ passed: 2, total: 3 })
    expect(testCounts('=== 1 failed, 4 passed, 1 error in 0.1s ===', 1)).toEqual({ passed: 4, total: 6 })
    expect(testCounts('Tests:       1 failed, 3 passed, 4 total', 1)).toEqual({ passed: 3, total: 4 })
    expect(testCounts('      Tests  1 failed | 5 passed (6)', 1)).toEqual({ passed: 5, total: 6 })
    expect(testCounts('      Tests  2 failed (2)', 1)).toEqual({ passed: 0, total: 2 })
    expect(testCounts('done', 0)).toEqual({ passed: 1, total: 1 })
    expect(testCounts('crashed', 1)).toEqual({ passed: 0, total: 1 })
  })
})
