import { describe, expect, it } from 'vitest'
import { lines, people } from './fixtures.js'
import { chainAbove, directReports, isLeaderOf } from './org.js'

describe('reporting lines', () => {
  it('walks the chain from the closest leader up', () => {
    expect(chainAbove(people.analyst, lines)).toEqual([people.manager, people.director, people.ceo])
  })

  it('treats any leader above as a leader of the person', () => {
    expect(isLeaderOf(people.director, people.analyst, lines)).toBe(true)
    expect(isLeaderOf(people.peer, people.analyst, lines)).toBe(false)
    expect(isLeaderOf(people.analyst, people.analyst, lines)).toBe(false)
  })

  it('lists direct reports only', () => {
    expect(directReports(people.manager, lines).sort()).toEqual([people.analyst, people.peer].sort())
  })

  it('stops on a cycle', () => {
    const cyclic = new Map<string, string | null>([
      ['a', 'b'],
      ['b', 'a'],
    ])
    expect(chainAbove('a', cyclic)).toEqual(['b'])
  })
})
