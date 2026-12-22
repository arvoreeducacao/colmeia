import { describe, expect, it } from 'vitest'
import { isCodingToken, tokenFromPath } from './api.js'
import {
  budgetUsed,
  callCount,
  challengeCount,
  clock,
  fileSize,
  nextStep,
  remaining,
  setPlace,
  watchingText,
} from './copy.js'

describe('candidate trial page helpers', () => {
  it('reads the token from the page address', () => {
    expect(tokenFromPath('/public/trial/abcdefghijklmnopqrstuvwxyz012345')).toBe(
      'abcdefghijklmnopqrstuvwxyz012345',
    )
    expect(tokenFromPath('/public/trial/short')).toBeNull()
    expect(tokenFromPath('/public/trial/abcdefghijklmnopqrstuvwxyz/extra')).toBeNull()
  })

  it('says who is watching', () => {
    expect(watchingText(['Ana'])).toBe('Ana está acompanhando')
    expect(watchingText(['Ana', 'Bia'])).toBe('Ana e Bia estão acompanhando')
    expect(watchingText(['Ana', 'Bia', 'Caio'])).toBe('3 pessoas estão acompanhando')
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

  it('counts down the coding time, the AI budget and file sizes', () => {
    const now = Date.parse('2026-12-16T13:00:00Z')
    expect(remaining('2026-12-16T13:25:30Z', now)).toBe('25:30')
    expect(remaining('2026-12-16T14:30:05Z', now)).toBe('1:30:05')
    expect(remaining('2026-12-16T12:00:00Z', now)).toBe('00:00')
    expect(budgetUsed(1.5, 5)).toBe(30)
    expect(budgetUsed(9, 5)).toBe(100)
    expect(fileSize(512)).toBe('512 B')
    expect(fileSize(2048)).toBe('2 KB')
    expect(fileSize(3 * 1024 * 1024)).toBe('3.0 MB')
  })

  it('names the place of a challenge in a set', () => {
    expect(challengeCount(2)).toBe('dois desafios')
    expect(challengeCount(5)).toBe('5 desafios')
    expect(setPlace(1, 3)).toBe('Desafio 2 de 3')
  })

  it('tells a coding link from a call link', () => {
    expect(isCodingToken('c_abcdefghijklmnopqrstuvwxyz')).toBe(true)
    expect(isCodingToken('abcdefghijklmnopqrstuvwxyz')).toBe(false)
  })
})
