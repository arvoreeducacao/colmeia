import { describe, expect, it } from 'vitest'
import { analyzeText, classify } from './rules.js'

const verdictOf = (text: string) => classify(analyzeText(text, 'empresa.com.br'))

describe('security agent rules', () => {
  it('flags a password request with a link on a look-alike domain as a likely scam', () => {
    const analysis = analyzeText(
      'Sua senha expira hoje. Confirme em https://empresa-conta.net/login agora.',
      'empresa.com.br',
    )
    expect(analysis.lookalike).toBe(true)
    expect(analysis.domains).toContain('empresa-conta.net')
    expect(analysis.signals).toEqual(['lookalike', 'credential', 'urgency', 'link'])
    expect(classify(analysis)).toBe('likely_scam')
  })

  it('does not take the official domain or its subdomains as look-alikes', () => {
    expect(analyzeText('Veja em https://rh.empresa.com.br/ferias', 'empresa.com.br').lookalike).toBe(false)
    expect(analyzeText('Escreva para pessoas@empresa.com.br', 'empresa.com.br').lookalike).toBe(false)
  })

  it('calls one strong signal or a hurried link suspicious and plain text safe', () => {
    expect(verdictOf('Segue o boleto do mês.')).toBe('suspicious')
    expect(verdictOf('Responda hoje: https://exemplo.org/form')).toBe('suspicious')
    expect(verdictOf('Bom dia, a reunião mudou para as 15h.')).toBe('safe')
  })

  it('treats a person who already typed the password as compromised', () => {
    const analysis = analyzeText('Acho que caí no golpe, digitei minha senha', 'empresa.com.br')
    expect(analysis.compromised).toBe(true)
    expect(classify(analysis)).toBe('likely_scam')
    expect(analyzeText('Acho que caí num golpe', 'empresa.com.br').compromised).toBe(true)
  })

  it('counts payment and attachment as strong signals', () => {
    expect(verdictOf('Pague o Pix e abra o anexo fatura.html')).toBe('likely_scam')
  })
})
