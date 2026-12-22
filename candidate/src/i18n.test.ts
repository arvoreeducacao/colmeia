import { afterEach, describe, expect, it } from 'vitest'
import { challengeCount, deadline, failureOf, setPlace, timeLeft } from './copy.js'
import { browserLocale, say, setLocale } from './i18n.js'
import { setupFailure, setupText } from './setup/messages.js'

describe('candidate page language', () => {
  afterEach(() => setLocale('pt'))

  it('speaks Portuguese until the interview says otherwise', () => {
    expect(say('Entregar', 'Submit')).toBe('Entregar')
    expect(setPlace(0, 2)).toBe('Desafio 1 de 2')
    expect(setupText().title).toBe('Traga o seu jeito de trabalhar')
  })

  it('speaks English in every helper', () => {
    setLocale('en')
    expect(setPlace(0, 2)).toBe('Challenge 1 of 2')
    expect(challengeCount(2)).toBe('two challenges')
    expect(challengeCount(7)).toBe('7 challenges')
    expect(deadline('2026-12-29T21:00:00Z')).toBe('December 29 at 6:00 PM')
    expect(failureOf(new Error('offline'))).toContain('We could not reach the server')
    expect(setupFailure(new Error('offline'))).toContain('That did not work')
    expect(setupText().files(2)).toBe('2 files')
  })

  it('counts the time left in days, then in seconds, and stops at the hour', () => {
    const at = '2026-12-29T21:00:00Z'
    const units = (now: string) => timeLeft(at, Date.parse(now))?.map((unit) => `${unit.value} ${unit.label}`)
    expect(units('2026-12-28T19:58:00Z')).toEqual(['1 dia', '1 hora', '2 minutos'])
    expect(units('2026-12-29T20:59:01Z')).toEqual(['0 horas', '0 minutos', '59 segundos'])
    expect(units(at)).toBeUndefined()
    setLocale('en')
    expect(units('2026-12-27T20:59:00Z')).toEqual(['2 days', '0 hours', '1 minute'])
  })

  it('picks the language of the browser before it knows the interview', () => {
    expect(browserLocale(['pt-BR', 'en-US'])).toBe('pt')
    expect(browserLocale(['en-US', 'pt'])).toBe('pt')
    expect(browserLocale(['en-US', 'es'])).toBe('en')
    expect(browserLocale([])).toBe('pt')
  })
})
