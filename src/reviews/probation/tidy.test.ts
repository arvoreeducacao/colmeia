import { describe, expect, it } from 'vitest'
import { tidyReading, tidyText } from './tidy.js'

describe('tidyText', () => {
  it.each(['</br>', "'}", '»}', '»', '»}<|end|>', '}</br>```json</br>', '\n```'])(
    'drops %j after the last sentence',
    (tail) => {
      expect(tidyText(`A pessoa bateu a meta. O time não deixou notas.${tail}`)).toBe(
        'A pessoa bateu a meta. O time não deixou notas.',
      )
    },
  )

  it.each([
    'A pessoa bateu a meta.',
    'A pessoa disse: "quero seguir."',
    'A pessoa disse: «quero seguir.»',
    'A pessoa disse: “quero seguir.”',
    'Bateu a meta (120%)',
    'Sem ponto no fim',
    'Fez 12 ligações para uma meta de 45 <por dia>',
  ])('keeps %j', (text) => {
    expect(tidyText(text)).toBe(text)
  })
})

describe('tidyReading', () => {
  it('cleans every text and keeps the empty ones empty', () => {
    expect(
      tidyReading({
        summary: 'Resumo.</br>',
        risk: false,
        riskReason: null,
        suggestion: "Marcar uma conversa.'}",
        rows: [{ topic: 'Ritmo', atHiring: null, today: 'Liga bem.»}', signal: 'ok' }],
      }),
    ).toEqual({
      summary: 'Resumo.',
      risk: false,
      riskReason: null,
      suggestion: 'Marcar uma conversa.',
      rows: [{ topic: 'Ritmo', atHiring: null, today: 'Liga bem.', signal: 'ok' }],
    })
  })
})
