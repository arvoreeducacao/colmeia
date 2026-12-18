import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { renderSignedIn } from '../../app/test-render.js'
import { fixtureSession } from '../../session/fixture-session.js'
import { askFeedback, decideFeedback, mineSchema, shareFeedback } from './api.js'
import { exampleMine } from './example.js'
import { feature } from './feature.js'
import { FeedbackBody } from './feedback-page.js'

const body = (data = exampleMine()) => renderToStaticMarkup(<FeedbackBody data={data} onSaved={() => {}} />)

describe('feedback in Eu', () => {
  it('parses the example with the contract schema', () => {
    expect(mineSchema.parse(exampleMine())).toEqual(exampleMine())
  })

  it('shows the menu entry to everyone, under Eu', () => {
    const html = renderSignedIn('/me/feedback', { ...fixtureSession, roles: ['employee'] }, [feature])
    expect(html).toContain('href="/me/feedback"')
  })

  it('shows each received feedback in the SBI form, with the choice to share', () => {
    const html = body()
    expect(html).toContain('De Caio Ramos')
    expect(html).toContain('Situação')
    expect(html).toContain('Comportamento')
    expect(html).toContain('Impacto')
    expect(html).toContain('Compartilhar com a minha liderança')
    expect(html).toContain('Você pediu a Davi Nunes')
    expect(html).toContain('texto pronto, esperando o ok')
    expect(html).toContain('Organizado pela IA, aprovado por Caio')
    expect(html).toContain('e-dot warn')
    expect(html).toContain('Ver texto')
    expect(html).not.toContain('Entregar para Fábio')
    expect(html).not.toContain('o agente')
  })

  it('opens the text that waits for the giver ok, with the choice to deliver or discard', () => {
    const html = renderToStaticMarkup(
      <FeedbackBody data={exampleMine()} onSaved={() => {}} reviewing="g-1" />,
    )
    expect(html).toContain('Fechar texto')
    expect(html).toContain('Entregar para Fábio')
    expect(html).toContain('Voltamos ao ar em meia hora')
    expect(html.match(/<textarea[^>]*e-ai-wash/g)).toHaveLength(3)
    expect(html.match(/Escrita pela IA/g)).toHaveLength(3)
    expect(html.match(/class="fb-review-field e-ai-draft"/g)).toHaveLength(3)
  })

  it('keeps a line after delivering, and offers to undo a discard', () => {
    const html = renderToStaticMarkup(
      <FeedbackBody
        data={{ ...exampleMine(), given: [] }}
        onSaved={() => {}}
        initialOutcomes={[
          { id: 'g-1', kind: 'delivered', name: 'Fábio', at: '2027-03-05T13:42:00.000Z' },
          { id: 'g-2', kind: 'discarded', name: 'Davi', at: '2027-03-05T13:43:00.000Z' },
        ]}
      />,
    )
    expect(html).toContain('Entregou para Fábio às 10:42')
    expect(html).toContain('Feedback para Davi descartado')
    expect(html.match(/>Desfazer</g)).toHaveLength(1)
    expect(html).toContain('fb-outcome e-fresh')
  })

  it('tells the person when Gente has not switched it on and keeps the forms closed', () => {
    const html = body({ ...exampleMine(), enabled: false })
    expect(html).toContain('O feedback entre pessoas ainda não está ligado')
    expect(html).not.toMatch(/type="submit"[^>]*disabled/)
  })

  it('sends the request and the choice to share to the API', async () => {
    const calls: { url: string; body: string }[] = []
    const fetcher = (async (url: string, init: RequestInit) => {
      calls.push({ url, body: String(init.body) })
      return new Response(JSON.stringify(exampleMine()), { status: 200 })
    }) as unknown as typeof fetch
    await askFeedback('p-caio', '', fetcher)
    await shareFeedback('f-1', true, fetcher)
    await decideFeedback('g-1', 'send', undefined, fetcher)
    expect(calls).toEqual([
      { url: '/api/feedback/ask', body: '{"giverId":"p-caio","topic":null}' },
      { url: '/api/feedback/f-1/share', body: '{"shared":true}' },
      { url: '/api/feedback/g-1/decide', body: '{"choice":"send"}' },
    ])
  })
})
