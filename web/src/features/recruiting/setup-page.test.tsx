import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { renderSignedIn } from '../../app/test-render.js'
import { fixtureSession } from '../../session/fixture-session.js'
import { buildExampleData, exampleIds } from './api/example-data.js'
import type { OpeningSetup } from './api/schemas.js'
import { feature } from './feature.js'
import { changeValue, type SetupOutcome, SetupView, stagesSubtitle, workplaceLine } from './setup-page.js'

const setup = buildExampleData(new Date(2026, 11, 15, 15, 0)).setups[0] as OpeningSetup
const published: OpeningSetup = { ...setup, draftChanges: null, changes: [], test: null }

const render = (
  props: {
    setup?: OpeningSetup
    busy?: boolean
    failed?: boolean
    outcome?: SetupOutcome | null
    confirming?: boolean
  } = {},
) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <SetupView
        setup={props.setup ?? setup}
        busy={props.busy}
        failed={props.failed}
        outcome={props.outcome}
        initialConfirming={props.confirming}
        onPassRule={() => {}}
        onTest={() => {}}
        onPublish={() => {}}
      />
    </MemoryRouter>,
  )

describe('setup helpers', () => {
  it('shows a change as new or as before and after', () => {
    expect(changeValue({ label: 'x', before: null, after: 'nova' })).toBe('nova')
    expect(changeValue({ label: 'x', before: '6', after: '7' })).toBe('6 → 7')
  })

  it('joins workplace mode, city and days', () => {
    expect(workplaceLine({ mode: 'hybrid', city: 'Rio de Janeiro', days: 'ter a qui' })).toBe(
      'Híbrido · Rio de Janeiro, ter a qui',
    )
    expect(workplaceLine({ mode: 'remote', city: null, days: null })).toBe('Remoto')
  })

  it('names the template and the number of changes', () => {
    expect(stagesSubtitle({ template: 'SDR', draftChanges: 2 })).toBe('do modelo SDR, com 2 mudanças')
    expect(stagesSubtitle({ template: 'SDR', draftChanges: null })).toBe('do modelo SDR')
    expect(stagesSubtitle({ template: null, draftChanges: 1 })).toBe('com 1 mudança')
    expect(stagesSubtitle({ template: null, draftChanges: null })).toBeNull()
  })
})

describe('setup page', () => {
  it('shows the path back to the opening and the draft state', () => {
    const html = render()
    expect(html).toContain('href="/openings"')
    expect(html).toMatch(new RegExp(`href="/openings/${exampleIds.sdrOpening}"[^>]*>SDR Júnior</a>`))
    expect(html).toContain('<span aria-current="page">Como esta vaga roda</span>')
    expect(html).toContain('<span class="rc-draft-state">rascunho · 2 mudanças</span>')
    expect(html).toMatch(
      /<button type="button" class="e-btn e-btn-default">.*Testar nas últimas 40<\/button>/,
    )
    expect(html).toContain('<button type="button" class="e-btn e-btn-primary">Publicar</button>')
  })

  it('lists every stage with who does it, what it uses and how to pass', () => {
    const html = render()
    expect(html.match(/class="rc-setup-n"/g)).toHaveLength(setup.stages.length)
    expect(html).toContain('<b class="rc-setup-stage-title">Prova de IA</b>')
    expect(html).toContain('<small class="rc-setup-stage-detail">na inscrição</small>')
    expect(html).toContain('IA corrige')
    expect(html).toContain('Joana')
    expect(html).toContain('<span class="e-visually-hidden">Prova: </span>Mensagem para escola que sumiu')
    expect(html).toContain('<li class="rc-use-note">tira quem mora fora do Rio</li>')
    expect(html).toContain('Para passar em Prova de IA')
    expect(html).toMatch(/<option value="nota 7 ou mais" selected="">nota 7 ou mais<\/option>/)
    expect(html).toContain('<span class="rc-rule">Joana aprova</span>')
  })

  it('shows what asks for approval, the profile, the test and the changes', () => {
    const html = render()
    expect(html).toContain('Pede sua aprovação')
    expect(html).toContain('Reprovar com devolutiva')
    expect(html).toContain('<li class="e-chip">Ligação fria</li>')
    expect(html).toContain('<dd>R$ 2.000 + comissão</dd>')
    expect(html).toContain('<dd>Híbrido · Rio de Janeiro, ter a qui</dd>')
    expect(html).toContain('Testando o rascunho')
    expect(html).toMatch(/role="progressbar"[^>]*aria-valuemax="40" aria-valuenow="25"/)
    expect(html).toContain('25 de 40 candidaturas refeitas com as mudanças.')
    expect(html).toContain('<dt>Passariam da ligação</dt><dd class="e-num">12 → 10</dd>')
    expect(html).toContain('<dt>Mudaram de lado</dt><dd class="e-num">3</dd>')
    expect(html).toContain('<dt>Ligação · nota mínima</dt><dd class="e-num">6 → 7</dd>')
  })

  it('marks a finished test', () => {
    const html = render({ setup: { ...setup, test: { done: 40, total: 40, results: [], flipped: 0 } } })
    expect(html).toContain('Rascunho testado')
    expect(html).not.toContain('Testando o rascunho')
  })

  it('suggests a test when the draft has none', () => {
    const html = render({ setup: { ...setup, test: null } })
    expect(html).toContain('Teste antes de publicar')
    expect(html).toContain('refaz as últimas 40 candidaturas')
  })

  it('turns off test and publish when everything is published', () => {
    const html = render({ setup: published })
    expect(html).toContain('<span class="rc-draft-state">tudo publicado</span>')
    expect(html).toContain('<button type="button" class="e-btn e-btn-primary" disabled="">Publicar</button>')
    expect(html).not.toContain('Teste antes de publicar')
    expect(html).not.toContain('O que mudou')
  })

  it('asks before publishing', () => {
    const html = render({ confirming: true })
    expect(html).toContain(
      '<legend class="rc-confirm-text">Publicar 2 mudanças? As próximas candidaturas seguem as etapas novas.</legend>',
    )
    expect(html).toContain('Confirmar')
    expect(html).toContain('Cancelar')
  })

  it('locks the rules while saving and reports the result', () => {
    expect(render({ busy: true })).toMatch(/<select class="rc-select-input"[^>]*disabled=""/)
    expect(render({ outcome: 'published' })).toContain(
      '<p class="rc-outcome-bar" role="status">Publicado. As próximas candidaturas seguem estas etapas.</p>',
    )
    expect(render({ failed: true })).toContain('role="alert">Não deu certo. Tente de novo.</p>')
  })

  it('opens from the opening page link', () => {
    const html = renderSignedIn(`/openings/${exampleIds.sdrOpening}/setup`, fixtureSession, [feature])
    expect(html).toContain('Carregando')
  })
})
