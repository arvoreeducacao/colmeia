import { describe, expect, it } from 'vitest'
import { fittingCard, shortCard } from './example-data.js'
import { cardLines, decisions, failureMessage } from './pending.js'

describe('pending request cards', () => {
  it('offers approve and decline when the request fits', () => {
    expect(decisions(fittingCard).map((choice) => choice.label)).toEqual(['Aprovar', 'Recusar'])
    expect(cardLines(fittingCard)).toEqual([
      { tone: 'ok', text: 'Cabe: o time fica com 4 pessoas nos dias do pedido.' },
    ])
  })

  it('leads with the suggested dates when the team falls below the minimum', () => {
    const [suggested, asked, decline] = decisions(shortCard)
    expect(suggested).toMatchObject({
      label: 'Aprovar 4 a 10/jan',
      primary: true,
      dates: { startDate: '2027-01-04', endDate: '2027-01-10' },
    })
    expect(asked).toMatchObject({ type: 'approve', label: 'Como pediu', primary: false })
    expect(asked && 'dates' in asked).toBe(false)
    expect(decline).toMatchObject({ type: 'decline', label: 'Recusar' })
    expect(cardLines(shortCard)).toEqual([
      { tone: 'warn', text: 'De 28 a 30/dez o time fica com 2 pessoas. O mínimo é 3.' },
      { tone: 'info', text: 'De 4 a 10/jan não falta ninguém.' },
    ])
  })

  it('names a single short day and the labor rule problems', () => {
    const card = {
      ...shortCard,
      cltIssues: ['too_short' as const],
      check: { minimum: 3, lowestPresent: 1, shortDays: [{ date: '2026-12-28', present: 1 }] },
      suggestion: null,
    }
    expect(cardLines(card)).toEqual([
      { tone: 'warn', text: 'Férias precisam ter pelo menos 5 dias.' },
      { tone: 'warn', text: 'Em 28/dez o time fica com 1 pessoa. O mínimo é 3.' },
    ])
  })

  it('shows no decision to someone who cannot decide', () => {
    expect(decisions({ ...fittingCard, canDecide: false })).toEqual([])
    expect(cardLines({ ...fittingCard, check: { minimum: null, lowestPresent: 5, shortDays: [] } })).toEqual([
      { tone: 'ok', text: 'O time fica com pelo menos 5 pessoas nesses dias.' },
    ])
    expect(cardLines({ ...fittingCard, check: { minimum: null, lowestPresent: 0, shortDays: [] } })).toEqual([
      { tone: 'info', text: 'Ninguém do time fica trabalhando nesses dias.' },
    ])
  })

  it('tells the leader when the balance of the person is estimated', () => {
    expect(cardLines({ ...fittingCard, estimatedBalance: true })).toContainEqual({
      tone: 'info',
      text: 'O saldo de férias desta pessoa é estimado e ainda não veio da folha.',
    })
    expect(cardLines(fittingCard).map((line) => line.text)).not.toContain(
      'O saldo de férias desta pessoa é estimado e ainda não veio da folha.',
    )
  })

  it('turns api failures into text for the person', () => {
    expect(failureMessage({ error: 'overlap' })).toBe('Você já tem um pedido nessas datas.')
    expect(failureMessage({ error: 'clt_rules', issues: ['starts_on_rest'] })).toBe(
      'Férias não podem começar em folga ou feriado.',
    )
    expect(failureMessage({ error: 'boom' })).toBe('Não deu para enviar o pedido. Tente de novo.')
  })
})
