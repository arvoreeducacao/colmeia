import { describe, expect, it } from 'vitest'
import { tokenFromPath } from './api.js'
import { callCount, clock, nextStep } from './copy.js'

describe('candidate trial page helpers', () => {
  it('reads the token from the page address', () => {
    expect(tokenFromPath('/public/trial/abcdefghijklmnopqrstuvwxyz012345')).toBe(
      'abcdefghijklmnopqrstuvwxyz012345',
    )
    expect(tokenFromPath('/public/trial/short')).toBeNull()
    expect(tokenFromPath('/public/trial/abcdefghijklmnopqrstuvwxyz/extra')).toBeNull()
  })

  it('formats the call clock and the number of calls', () => {
    expect(clock(0)).toBe('00:00')
    expect(clock(605)).toBe('10:05')
    expect(callCount(0)).toBe('nenhuma ligação')
    expect(callCount(1)).toBe('uma ligação')
    expect(callCount(3)).toBe('3 ligações')
  })

  it('points to the first call still to make', () => {
    const step = (n: number, status: 'done' | 'retry_available' | 'pending') =>
      ({ step: n, status }) as Parameters<typeof nextStep>[0][number]
    expect(nextStep([step(1, 'done'), step(2, 'retry_available'), step(3, 'pending')])?.step).toBe(2)
    expect(nextStep([step(1, 'done')])).toBeUndefined()
  })
})
