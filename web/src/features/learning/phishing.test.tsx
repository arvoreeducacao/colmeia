import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderSignedIn } from '../../app/test-render.js'
import { fixtureSession } from '../../session/fixture-session.js'
import { feature } from './feature.js'
import {
  createCampaign,
  errorCode,
  PhishingRequestError,
  runCampaignAction,
  sendTest,
} from './phishing-api.js'
import { phishingExample } from './phishing-example.js'
import {
  actionsFor,
  CampaignCard,
  formatMoment,
  NewCampaignForm,
  PhishingBoardView,
  sendingNote,
} from './phishing-page.js'

afterEach(() => vi.unstubAllGlobals())

const view = (board = phishingExample, creating = false) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <PhishingBoardView board={board} creating={creating} onCreating={() => {}} onChanged={() => {}} />
    </MemoryRouter>,
  )

describe('phishing page', () => {
  it('opens from the tracks page for the people team', () => {
    const html = renderSignedIn('/tracks', { ...fixtureSession, roles: ['employee', 'people_team'] }, [
      feature,
    ])
    expect(html).toContain('href="/tracks/phishing"')
    expect(renderSignedIn('/tracks/phishing', fixtureSession, [feature])).toContain(
      '<h1>Iscas de phishing</h1>',
    )
  })

  it('says when sending is off, limited to the test list or real', () => {
    expect(sendingNote({ enabled: false, provider: 'log', testOnly: false })).toContain('desligado')
    expect(sendingNote({ enabled: true, provider: 'cloudflare', testOnly: true })).toContain('lista de teste')
    expect(sendingNote({ enabled: true, provider: 'cloudflare', testOnly: false })).toContain('de verdade')
  })

  it('offers the person the next actions for each status', () => {
    expect(actionsFor('draft')).toEqual(['start'])
    expect(actionsFor('running')).toEqual(['pause', 'finish'])
    expect(actionsFor('paused')).toEqual(['resume', 'finish'])
    expect(actionsFor('finished')).toEqual([])
  })

  it('shows campaigns with totals only and the scenarios with their readiness', () => {
    const html = view()
    expect(html).toContain('Piloto de janeiro')
    expect(html).toContain('Rascunho')
    expect(html).toContain('>Iniciar</button>')
    expect(html).toContain('Abriram o link')
    expect(html).toContain('>14</dd>')
    expect(html).toContain('próximo envio 16 de dez')
    expect(html).toContain('Os números contam e-mails, não pessoas pelo nome.')
    expect(html.match(/Mandar um teste para mim/g)).toHaveLength(3)
    expect(html.match(/Sem domínio/g)).toHaveLength(2)
    expect(view({ ...phishingExample, campaigns: [] })).toContain('Nenhuma campanha ainda.')
  })

  it('formats the next send in the company time zone', () => {
    expect(formatMoment('2026-12-16T14:20:00.000Z')).toBe('16 de dez, 11:20')
  })

  it('builds a draft only from ready scenarios and says nothing leaves before Start', () => {
    const html = renderToStaticMarkup(
      <NewCampaignForm scenarios={phishingExample.scenarios} onCreated={() => {}} onCancel={() => {}} />,
    )
    expect(html.match(/type="checkbox"/g)).toHaveLength(3)
    expect(html).not.toContain('Entrega retida')
    expect(html).toContain('Nada sai antes de alguém clicar em Iniciar.')
    expect(html).toContain('<option value="10" selected="">10 dias</option>')
  })

  it('hides the funnel of a draft', () => {
    const [draft] = phishingExample.campaigns
    if (!draft) throw new Error('missing draft')
    const html = renderToStaticMarkup(
      <CampaignCard campaign={draft} scenarios={phishingExample.scenarios} onChanged={() => {}} />,
    )
    expect(html).not.toContain('ph-funnel')
    expect(html).toContain('Boleto em aberto, Documento para assinar')
  })
})

describe('phishing api', () => {
  it('posts the campaign for everyone, the actions and the test', async () => {
    const call = vi.fn(
      async () =>
        new Response(
          JSON.stringify({ id: 'c1', status: 'running', to: 'x', delivered: true, dryRun: false }),
        ),
    )
    vi.stubGlobal('fetch', call)
    await createCampaign({ name: 'A', scenarioKeys: ['billing-overdue'], windowDays: 5 })
    await runCampaignAction('c1', 'start')
    await sendTest('billing-overdue')
    const calls = call.mock.calls as unknown as [string, RequestInit][]
    expect(calls.map(([url]) => url)).toEqual([
      '/api/learning/phishing/campaigns',
      '/api/learning/phishing/campaigns/c1/start',
      '/api/learning/phishing/test',
    ])
    expect(JSON.parse(String(calls[0]?.[1].body))).toMatchObject({ audience: { kind: 'everyone' } })
  })

  it('turns the server error into a code the page can explain', async () => {
    vi.stubGlobal(
      'fetch',
      async () => new Response(JSON.stringify({ error: 'no_audience' }), { status: 422 }),
    )
    const error = await runCampaignAction('c1', 'start').catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(PhishingRequestError)
    expect(errorCode(error)).toBe('no_audience')
    vi.stubGlobal('fetch', async () => new Response('oops', { status: 500 }))
    expect(errorCode(await sendTest('x').catch((caught: unknown) => caught))).toBe('failed')
    expect(errorCode(new Error('x'))).toBe('failed')
  })
})
