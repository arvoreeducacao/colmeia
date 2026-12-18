import { describe, expect, it } from 'vitest'
import { conversationTeam, pseudonymize, safeClimate } from './climate.js'

const people = [
  { name: 'Marcos Lima', preferredName: null, workEmail: 'marcos@example.com' },
  { name: 'Bruna Prado', preferredName: 'Bru', workEmail: 'bruna@example.com' },
]

describe('meeting climate', () => {
  it('hides every name and e-mail before the model reads the transcript', () => {
    const { text, labels } = pseudonymize(
      'Marcos Lima: Bru, manda para marcos@example.com.\nBruna: Combinado, Marcos.\nMarcosa: oi',
      people,
    )
    expect(labels).toEqual(['P1', 'P2'])
    expect(text).toBe('P1: P2, manda para P1.\nP2: Combinado, P1.\nMarcosa: oi')
  })

  it('keeps the sentiment and drops themes with names, labels or quotes', () => {
    const climate = safeClimate(
      {
        sentiment: 2,
        themes: ['Carga de trabalho', 'Marcos sem tempo', 'P2 cansada', '"prazo curto"'],
      },
      people,
      ['P1', 'P2'],
    )
    expect(climate).toEqual({ sentiment: 2, themes: ['carga de trabalho'] })
  })

  it('files the meeting under the leader team, or the team most people share', () => {
    const a = { id: 'a', teamId: 't1' }
    const b = { id: 'b', teamId: 't2' }
    const c = { id: 'c', teamId: 't2' }
    expect(conversationTeam([a, b, c], { teamId: 't1' })).toBe('t1')
    expect(conversationTeam([a, b, c], undefined)).toBe('t2')
    expect(conversationTeam([{ id: 'd', teamId: null }], undefined)).toBeNull()
  })
})
