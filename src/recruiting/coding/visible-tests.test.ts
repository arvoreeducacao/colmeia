import { describe, expect, it } from 'vitest'
import { hiddenCounts, sumCounts, testCounts, visibleCommandOf } from './visible-tests.js'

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

describe('the hidden tests of a delivery', () => {
  it('are counted one by one, not by command', () => {
    expect(hiddenCounts('ℹ pass 4\nℹ fail 0\n', 0)).toEqual({ passed: 4, total: 4 })
    expect(hiddenCounts('2 failed, 3 passed in 0.1s', 1)).toEqual({ passed: 3, total: 5 })
  })

  it('never contradict the exit code', () => {
    expect(hiddenCounts('ℹ pass 9\nℹ fail 0\n', 1)).toEqual({ passed: 0, total: 1 })
    expect(hiddenCounts('ℹ pass 0\nℹ fail 0\n', 0)).toEqual({ passed: 1, total: 1 })
  })

  it('count a command as one test when an older delivery has no detail', () => {
    expect(sumCounts([{ passed: true }, { passed: false, tests: { passed: 3, total: 4 } }])).toEqual({
      passed: 4,
      total: 5,
    })
  })
})
