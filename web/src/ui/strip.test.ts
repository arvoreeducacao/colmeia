import { describe, expect, it } from 'vitest'
import { centredScroll, hiddenSide } from './strip.js'

describe('scrolling strip', () => {
  it('says on which side there is more to see', () => {
    expect(hiddenSide({ scrollLeft: 0, clientWidth: 320, scrollWidth: 320 })).toBeNull()
    expect(hiddenSide({ scrollLeft: 0, clientWidth: 320, scrollWidth: 600 })).toBe('end')
    expect(hiddenSide({ scrollLeft: 120, clientWidth: 320, scrollWidth: 600 })).toBe('both')
    expect(hiddenSide({ scrollLeft: 280, clientWidth: 320, scrollWidth: 600 })).toBe('start')
  })

  it('centres the active item and never scrolls before the start', () => {
    expect(centredScroll({ clientWidth: 320 }, { start: 400, width: 80 })).toBe(280)
    expect(centredScroll({ clientWidth: 320 }, { start: 10, width: 80 })).toBe(0)
  })
})
