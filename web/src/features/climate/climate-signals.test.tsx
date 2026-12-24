import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import {
  byAttention,
  comparedWith,
  decidedLine,
  fellCount,
  foldable,
  noteColumns,
  SignalsView,
  shiftOf,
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

  it('marks a signal only when it moves by half a point or more', () => {
    expect(shiftOf({ current: 2.6, previous: 3.5 })).toBe('down')
    expect(shiftOf({ current: 3.5, previous: 3 })).toBe('up')
    expect(shiftOf({ current: 3.4, previous: 3.6 })).toBe('same')
    expect(shiftOf({ current: 2, previous: null })).toBe('same')
  })

  it('compares the survey with the company and every other signal with the weeks before', () => {
    const signal = { topic: 'Clima', current: 3.4, previous: 3.9, answers: 9 }
    expect(comparedWith({ ...signal, source: 'survey' })).toBe('empresa 3,9')
    expect(comparedWith({ ...signal, source: 'slack' })).toBe('antes 3,9')
    expect(comparedWith({ ...signal, source: 'survey', previous: null })).toBeNull()
  })

  it('lines up one column per signal, in the same order for every team', () => {
    const groups = exampleSignals().reading?.groups ?? []
    const labels = ['Pesquisa', 'Carga de trabalho', 'Bem-estar', 'Conversas', 'Slack']
    expect(noteColumns(groups).map((column) => column.label)).toEqual(labels)
    expect(noteColumns([...groups].reverse())).toHaveLength(labels.length)
    const html = render()
    expect(html.match(/sem nota/g)).toHaveLength(2)
  })

  it('opens the reading with how many teams fell, without counting the company', () => {
    const [sales, care, company] = exampleSignals().reading?.groups ?? []
    if (!sales || !care || !company) throw new Error('example changed')
    expect(fellCount([sales, care, { ...company, direction: 'worse' }])).toBe(1)
    expect(render()).toContain('1 time piorou nesta semana')
    expect(
      render({ ...exampleSignals(), reading: { id: 'r', week: '2026-12-14', groups: [care, company] } }),
    ).toContain('Nenhum time piorou nesta semana')
  })

  it('opens with the company, then what asks for attention, and always names who leads the team', () => {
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
    const html = render({
      ...exampleSignals(),
      reading: { id: 'r', week: '2026-12-14', groups: [care, careInner, sales, company] },
    })
    expect(html).toContain('Mostrar os 2 estáveis ou melhorando')
    expect(html).not.toContain('time de Lia Prado')
    expect(html).toContain('time de Ícaro Nogueira')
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
      'com base em pesquisa, check-in semanal, conversas e Slack',
    )
    expect(t.help).toBe(
      'Notas de 1 a 5. Compara as últimas 3 semanas com as 3 anteriores. Piora ou melhora com diferença de 0,5 ou mais. Só times com 5 pessoas ou mais.',
    )
    const sources = exampleSignals().sources.map((item) =>
      item.source === 'slack' ? { ...item, connected: false } : item,
    )
    expect(sourcesLine(sources)).toBe('com base em pesquisa, check-in semanal e conversas')
    const withoutConversations = sources.map((item) =>
      item.source === 'conversations' ? { ...item, connected: false } : item,
    )
    expect(sourcesLine(withoutConversations)).toBe('com base em pesquisa e check-in semanal')
    expect(sourcesLine(sources.map((item) => ({ ...item, connected: item.source === 'checkin' })))).toBe(
      'com base em check-in semanal',
    )
    expect(sourcesLine(sources.map((item) => ({ ...item, connected: false })))).toBe(
      'nenhum sinal conectado ainda',
    )
    const html = render()
    expect(html).not.toContain('não conectado')
    expect(html.match(/Escrita pela IA/g)).toHaveLength(1)
  })

  it('opens only the first proposal and keeps one primary action', () => {
    const html = render()
    expect(html.match(/e-btn-primary/g)).toHaveLength(1)
    expect(html).toContain('Mensagem para Ícaro Nogueira')
    expect(html.match(/aria-expanded="true"/g)).toHaveLength(1)
    expect(html).toContain('Sugestão da IA')
  })

  it('says what will appear while there is no reading or nobody answered', () => {
    expect(render({ ...exampleSignals(), reading: null })).toContain(
      'A primeira leitura sai na próxima segunda.',
    )
    expect(render({ ...exampleSignals(), reading: { id: 'r', week: '2026-12-14', groups: [] } })).toContain(
      'Nenhum time com 5 pessoas ou mais respondeu nas últimas semanas.',
    )
  })

  it('says when the message went out', () => {
    const approved = exampleDecision('7d1c0f3e-0000-4000-8000-000000000001', 'approve')
    expect(decidedLine({ ...approved, decidedAt: '2027-03-01T13:05:00.000Z' })).toBe(
      'Mandou para Ícaro Nogueira às 10:05',
    )
  })
})
