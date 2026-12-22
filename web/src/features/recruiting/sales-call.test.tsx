import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { renderSignedIn } from '../../app/test-render.js'
import { fixtureSession } from '../../session/fixture-session.js'
import { buildExampleData, exampleIds } from './api/example-data.js'
import { exampleSalesCallIds } from './api/example-sales-call.js'
import type { Application, TrialCalls } from './api/schemas.js'
import { feature } from './feature.js'
import { messages } from './messages.js'
import { ReviewLoading } from './recruiting-context.js'
import { activeTurn, callTabs, defaultCallTab, parseTranscript, trialCallsPath } from './sales-call.js'
import { personaNames, type SalesCallData, SalesCallView } from './sales-call-page.js'

const now = new Date(2026, 11, 15, 15, 0)
const data = buildExampleData(now)
const marina = data.applications[0] as Application
const review = data.trialCalls[exampleSalesCallIds.discountTrial] as TrialCalls

const render = (salesCall: Partial<SalesCallData> = {}, initialCall?: string) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <SalesCallView
        data={{
          application: marina,
          review,
          personas: personaNames(data.scenarios),
          exercise: null,
          row: null,
          ...salesCall,
        }}
        audioUrl={(callId) => `/audio/${callId}`}
        initialCall={initialCall}
      />
    </MemoryRouter>,
  )

describe('transcript', () => {
  it('reads each turn with who spoke and when', () => {
    const turns = parseTranscript('[00:04] Contato: Escola, bom dia.\n[01:07] Candidato: Oi!\ncontinua aqui')
    expect(turns).toEqual([
      { speaker: 'persona', atSec: 4, text: 'Escola, bom dia.' },
      { speaker: 'candidate', atSec: 67, text: 'Oi! continua aqui' },
    ])
    expect(parseTranscript(null)).toEqual([])
    expect(parseTranscript('texto solto')).toEqual([{ speaker: 'persona', atSec: 0, text: 'texto solto' }])
  })

  it('finds the turn being played', () => {
    const turns = parseTranscript('[00:04] Contato: a\n[00:10] Candidato: b')
    expect(activeTurn(turns, null)).toBe(-1)
    expect(activeTurn(turns, 2)).toBe(-1)
    expect(activeTurn(turns, 5)).toBe(0)
    expect(activeTurn(turns, 30)).toBe(1)
  })
})

describe('call tabs', () => {
  it('names each attempt and opens the graded one', () => {
    const tabs = callTabs(review)
    expect(tabs.map((tab) => tab.label)).toEqual(['Ligação 1 · tentativa 1', 'Ligação 1 · tentativa 2'])
    expect(defaultCallTab(tabs)).toBe(exampleSalesCallIds.discountSecondCall)
    expect(defaultCallTab([])).toBeUndefined()
  })

  it('builds the page address', () => {
    expect(trialCallsPath('o', 'a', 't')).toBe('/openings/o/applications/a/calls/t')
    expect(trialCallsPath('o', 'a', 't', '/me/openings')).toBe('/me/openings/o/applications/a/calls/t')
  })
})

describe('sales call view', () => {
  it('plays the recording and shows the transcript and the grade', () => {
    const html = render()
    expect(html).toMatch(/aria-checked="true"[^>]*>Ligação 1 · tentativa 2<\/button>/)
    expect(html).toContain('<h2 class="rc-call-title">Diretora que pede desconto</h2>')
    expect(html).toContain(`src="/audio/${exampleSalesCallIds.discountSecondCall}"`)
    expect(html).toContain('role="slider"')
    expect(html).toContain('aria-label="Gravação da ligação 1"')
    expect(html).toContain('0:00 / 6:40')
    expect(html).toContain('<b class="rc-turn-who">Sônia</b>')
    expect(html).toContain('<b class="rc-turn-who">Marina</b>')
    expect(html).toContain('aria-label="Ouvir a partir de 0:21"')
    expect(html).toContain('<b class="e-num">8,6</b> <span>de 10</span>')
    expect(html).toContain('<dt>Contornou o preço sem dar desconto?</dt><dd class="e-num">10</dd>')
    expect(html).toContain('Cumpriu')
    expect(html).toContain('O que pode melhorar')
    expect(html).toContain(`href="/openings/${marina.opening.id}/applications/${marina.id}"`)
  })

  it('explains an attempt that did not become a call', () => {
    const html = render({}, exampleSalesCallIds.discountFirstCall)
    expect(html).toContain('Esta tentativa não virou conversa e não conta para a nota.')
    expect(html).toContain('sem nota')
  })

  it('names the contact when the scenario is gone', () => {
    expect(render({ personas: {} })).toContain('<b class="rc-turn-who">Contato</b>')
  })

  it('shows an empty state before any call', () => {
    const html = render({ review: { steps: [{ step: 1, title: 'X', status: 'pending', calls: [] }] } })
    expect(html).toContain('Nenhuma ligação feita ainda')
  })

  it('opens from the application route with a skeleton', () => {
    const html = renderSignedIn(
      `/openings/${exampleIds.sdrOpening}/applications/${exampleIds.marinaApplication}/calls/${exampleSalesCallIds.discountTrial}`,
      fixtureSession,
      [feature],
    )
    expect(html).toContain('<div class="e-body rc-call" role="status" aria-busy="true">')
  })
})

describe('call and coding review loading', () => {
  const html = renderToStaticMarkup(<ReviewLoading />)

  it('draws the breadcrumb, the main column and the score column before the data arrives', () => {
    expect(html.match(/class="sk-bone rc-bone-crumb"/g)).toHaveLength(3)
    expect(html).toContain('<div class="e-body rc-call" role="status" aria-busy="true">')
    expect(html).toContain('<div class="rc-call-main" aria-hidden="true">')
    expect(html).toContain('<div class="rc-call-side" aria-hidden="true">')
    expect(html.match(/class="rc-bone-review-line"/g)).toHaveLength(6)
  })

  it('reads only the loading label to screen readers in the page body', () => {
    const body = html.slice(html.indexOf('<div class="e-body rc-call"'))
    const visible = body.replace(/<span class="e-visually-hidden">[^<]*<\/span>/, '').replace(/<[^>]+>/g, '')
    expect(visible).toBe('')
    expect(body).toContain(`<span class="e-visually-hidden">${messages.loading}</span>`)
  })
})
