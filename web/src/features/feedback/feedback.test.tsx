import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { renderSignedIn } from '../../app/test-render.js'
import { fixtureSession } from '../../session/fixture-session.js'
import { askFeedback, mineSchema, shareFeedback } from './api.js'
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
  })

  it('tells the person when Gente has not switched it on and keeps the forms closed', () => {
    const html = body({ ...exampleMine(), enabled: false })
    expect(html).toContain('O feedback entre pessoas ainda não está ligado')
    expect(html.match(/type="submit"[^>]*disabled=""/g)).toHaveLength(2)
  })

  it('sends the request and the choice to share to the API', async () => {
    const calls: { url: string; body: string }[] = []
    const fetcher = (async (url: string, init: RequestInit) => {
      calls.push({ url, body: String(init.body) })
      return new Response(JSON.stringify(exampleMine()), { status: 200 })
    }) as unknown as typeof fetch
    await askFeedback('p-caio', '', fetcher)
    await shareFeedback('f-1', true, fetcher)
    expect(calls).toEqual([
      { url: '/api/feedback/ask', body: '{"giverId":"p-caio","topic":null}' },
      { url: '/api/feedback/f-1/share', body: '{"shared":true}' },
    ])
  })
})
