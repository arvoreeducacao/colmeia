import { describe, expect, it } from 'vitest'
import { resultMove } from './result-keys.js'

describe('arrow keys from a search into its results', () => {
  it('goes down from the search and stops at the last result', () => {
    expect(resultMove('ArrowDown', -1, 3)).toEqual({ to: 'result', index: 0 })
    expect(resultMove('ArrowDown', 0, 3)).toEqual({ to: 'result', index: 1 })
    expect(resultMove('ArrowDown', 2, 3)).toBeNull()
    expect(resultMove('ArrowDown', -1, 0)).toBeNull()
  })

  it('goes up and back to the search from the first result', () => {
    expect(resultMove('ArrowUp', 2, 3)).toEqual({ to: 'result', index: 1 })
    expect(resultMove('ArrowUp', 0, 3)).toEqual({ to: 'search' })
  })

  it('jumps to both ends and returns to the search to keep typing', () => {
    expect(resultMove('Home', 2, 3)).toEqual({ to: 'result', index: 0 })
    expect(resultMove('End', 0, 3)).toEqual({ to: 'result', index: 2 })
    expect(resultMove('Escape', 1, 3)).toEqual({ to: 'search' })
    expect(resultMove('a', 1, 3)).toEqual({ to: 'search' })
  })

  it('leaves Enter, Space and Tab to the result and typing to the search', () => {
    for (const key of ['Enter', ' ', 'Tab']) expect(resultMove(key, 1, 3)).toBeNull()
    for (const key of ['a', 'Home', 'End', 'ArrowUp', 'Escape']) expect(resultMove(key, -1, 3)).toBeNull()
  })
})
