import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import {
  byAttention,
  decidedLine,
  foldable,
  repeatedNames,
  SignalsView,
  signalLine,
  sourcesLine,
} from './climate-signals.js'
import { signalsSchema } from './signals-api.js'
import { exampleDecision, exampleSignals } from './signals-example.js'
import { signalsMessages as t } from './signals-messages.js'

const render = (data = exampleSignals()) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <SignalsView data={data} />
    </MemoryRouter>,
  )

describe('climate reading by other signals', () => {
  it('keeps the example in the shape the server sends', () => {
    expect(signalsSchema.safeParse(exampleSignals()).success).toBe(true)
  })

  it('says how each signal compares', () => {
    expect(
      signalLine({ source: 'checkin', topic: 'Bem-estar', current: 2.74, previous: 3.6, answers: 8 }),
    ).toBe('Check-in · Bem-estar 2,7 (antes 3,6)')
    expect(signalLine({ source: 'survey', topic: 'Clima', current: 3.4, previous: 3.9, answers: 9 })).toBe(
      'Clima · 3,4 (empresa 3,9)',
    )
    expect(signalLine({ source: 'survey', topic: 'Clima', current: 3.7, previous: null, answers: 40 })).toBe(
      'Clima · 3,7',
    )
    expect(
      signalLine({ source: 'conversations', topic: 'Conversas', current: 2.6, previous: 3.5, answers: 8 }),
    ).toBe('Conversas · clima 2,6 (antes 3,5)')
    expect(
      signalLine({ source: 'conversations', topic: 'Conversas', current: 4, previous: null, answers: 8 }),
    ).toBe('Conversas · clima 4,0')
    expect(signalLine({ source: 'slack', topic: 'Slack', current: 2.8, previous: 3.4, answers: 7 })).toBe(
      'Slack · clima 2,8 (antes 3,4)',
    )
    expect(signalLine({ source: 'slack', topic: 'Slack', current: 3, previous: null, answers: 7 })).toBe(
      'Slack · clima 3,0',
    )
  })

  it('opens with the company, then what asks for attention, and names the leader when two teams share a name', () => {
    const [sales, care, company] = exampleSignals().reading?.groups ?? []
    if (!sales || !care || !company) throw new Error('example changed')
    const careInner = {
      ...care,
      id: 'g-care-inner',
      key: 'care-inner',
      direction: 'steady' as const,
      leader: { id: 'p-lia', name: 'Lia Prado' },
      signals: [{ source: 'slack' as const, topic: 'Slack', current: 2, previous: null, answers: 6 }],
    }
    const ordered = byAttention([care, careInner, sales, company])
    expect(ordered.map((group) => group.id)).toEqual([company.id, sales.id, careInner.id, care.id])
    expect([...repeatedNames(ordered)]).toEqual(['Atendimento'])
    const html = render({
      ...exampleSignals(),
      reading: { id: 'r', week: '2026-12-14', groups: [care, careInner, sales, company] },
    })
    expect(html).toContain('Mostrar os 2 estáveis ou melhorando')
    expect(html).not.toContain('time de Lia Prado')
    expect(html).not.toContain('time de Ícaro Nogueira')
    expect(html).toContain('Vendas')
    expect(html).not.toContain('Atendimento')
    expect([care, careInner, sales, company].filter(foldable).map((group) => group.id)).toEqual([
      care.id,
      careInner.id,
    ])
  })

  it('waits for Gente to switch it on', () => {
    const html = render({ ...exampleSignals(), enabled: false, reading: null })
    expect(html).toContain('A leitura começa quando o time de Gente ligar.')
    expect(html).toContain('href="/settings/agents"')
    expect(html).not.toContain('Aprovar e mandar')
  })

  it('lists only the connected sources and keeps only the number rule in the help', () => {
    expect(sourcesLine(exampleSignals().sources)).toBe(
      'Com base em: pesquisa, check-in semanal, conversas e Slack',
    )
    expect(t.help).toBe(
      'Notas de 1 a 5. Compara as últimas 3 semanas com as 3 anteriores. Piora ou melhora com diferença de 0,5 ou mais. Só times com 5 pessoas ou mais.',
    )
    const sources = exampleSignals().sources.map((item) =>
      item.source === 'slack' ? { ...item, connected: false } : item,
    )
    expect(sourcesLine(sources)).toBe('Com base em: pesquisa, check-in semanal e conversas')
    const withoutConversations = sources.map((item) =>
      item.source === 'conversations' ? { ...item, connected: false } : item,
    )
    expect(sourcesLine(withoutConversations)).toBe('Com base em: pesquisa e check-in semanal')
    expect(sourcesLine(sources.map((item) => ({ ...item, connected: item.source === 'checkin' })))).toBe(
      'Com base em: check-in semanal',
    )
    expect(sourcesLine(sources.map((item) => ({ ...item, connected: false })))).toBe(
      'Nenhum sinal conectado ainda.',
    )
    const html = render()
    expect(html).not.toContain('não conectado')
    expect(html.match(/Escrita pela IA/g)).toHaveLength(1)
  })

  it('opens only the first proposal and keeps one primary action', () => {
    const html = render()
    expect(html.match(/e-btn-primary/g)).toHaveLength(1)
    expect(html).toContain('Mensagem para Ícaro Nogueira')
    expect(html).toContain('Sugestão: Nenhuma ação nesta semana')
  })

  it('says when the message went out', () => {
    const approved = exampleDecision('7d1c0f3e-0000-4000-8000-000000000001', 'approve')
    expect(decidedLine({ ...approved, decidedAt: '2027-03-01T13:05:00.000Z' })).toBe(
      'Mandou para Ícaro Nogueira às 10:05',
    )
  })
})
