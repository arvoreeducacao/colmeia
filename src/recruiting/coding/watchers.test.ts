import { describe, expect, it } from 'vitest'
import { Watchers } from './watchers.js'

describe('who is watching', () => {
  it('keeps each person for a short while after the last look', () => {
    let now = 0
    const watchers = new Watchers(() => now)
    watchers.mark('s1', 'ana')
    now = 20_000
    watchers.mark('s1', 'bia')
    expect(watchers.current('s1')).toEqual(['ana', 'bia'])
    expect(watchers.current('s2')).toEqual([])
    now = 30_000
    expect(watchers.current('s1')).toEqual(['bia'])
    now = 60_000
    expect(watchers.current('s1')).toEqual([])
  })
})
