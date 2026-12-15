import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderSignedIn } from '../../app/test-render.js'
import { fixtureSession } from '../../session/fixture-session.js'
import { CampaignEditor, initialState } from './campaign-editor-page.js'
import {
  audienceSummary,
  daysPhrase,
  editorProblem,
  planShort,
  planSummary,
  withOption,
} from './campaign-plan.js'
import { feature } from './feature.js'
import {
  defaultPlan,
  errorCode,
  PhishingRequestError,
  phishingBoardSchema,
  runCampaignAction,
  saveCampaign,
  sendTest,
} from './phishing-api.js'
import { phishingExample } from './phishing-example.js'
import { actionsFor, CampaignCard, formatMoment, PhishingBoardView, sendingNote } from './phishing-page.js'

afterEach(() => vi.unstubAllGlobals())

const view = (board = phishingExample) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <PhishingBoardView board={board} onChanged={() => {}} />
    </MemoryRouter>,
  )

const editor = (campaign: (typeof phishingExample.campaigns)[number] | null = null) =>
  renderToStaticMarkup(
    <CampaignEditor board={phishingExample} campaign={campaign} onSaved={() => {}} onCancel={() => {}} />,
  )

const [exampleDraft, exampleRunning] = phishingExample.campaigns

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

  it('hides the funnel of a draft and offers to edit it', () => {
    if (!exampleDraft) throw new Error('missing draft')
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <CampaignCard campaign={exampleDraft} board={phishingExample} onChanged={() => {}} />
      </MemoryRouter>,
    )
    expect(html).not.toContain('ph-funnel')
    expect(html).toContain('Boleto em aberto, Documento para assinar')
    expect(html).toContain('Times: Vendas e Atendimento · 2 e-mails, 14 dias entre eles')
    expect(html).toContain('href="/tracks/phishing/campaigns/campaign-2"')
  })

  it('shows the recurrence and the next round of a running campaign, without an edit link', () => {
    if (!exampleRunning) throw new Error('missing campaign')
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <CampaignCard campaign={exampleRunning} board={phishingExample} onChanged={() => {}} />
      </MemoryRouter>,
    )
    expect(html).toContain('Todo mundo · 1 e-mail · a cada 3 meses')
    expect(html).toContain('próxima rodada 1 de mar')
    expect(html).not.toContain('/campaigns/campaign-1')
  })

  it('opens the new campaign screen from the board', () => {
    const session = { ...fixtureSession, roles: ['employee' as const, 'people_team' as const] }
    expect(renderSignedIn('/tracks/phishing/campaigns/new', session, [feature])).toContain(
      '<h1>Iscas de phishing</h1>',
    )
  })
})

describe('campaign editor', () => {
  it('starts a new campaign with the default plan, ready scenarios and everyone', () => {
    const state = initialState(phishingExample, null)
    expect(state.plan).toEqual(defaultPlan)
    expect(state.audience).toEqual({ kind: 'everyone' })
    expect(state.scenarioKeys).toEqual(['billing-overdue', 'document-to-sign', 'account-password-expiring'])
    const html = editor()
    expect(html).toContain('Nova campanha')
    expect(html).toContain('>Criar rascunho</button>')
    expect(html).not.toContain('Entrega retida')
    expect(html).toMatch(/id="[^"]+-emails" role="combobox"[^>]*><span class="e-select-value">1 e-mail</)
    expect(html).toMatch(/id="[^"]+-repeat" role="combobox"[^>]*><span class="e-select-value">30 dias</)
    expect(html).toMatch(/id="[^"]+-recurrence" role="combobox"[^>]*><span class="e-select-value">Não repete</)
    expect(html).toMatch(/aria-label="Segunda" type="button" role="checkbox" aria-checked="true"/)
    expect(html).toMatch(/aria-label="Sábado" type="button" role="checkbox" aria-checked="false"/)
    expect(html).toMatch(/id="[^"]+-gap" role="combobox"[^>]*disabled=""/)
  })

  it('shows the safety rules as fixed chips, never as fields', () => {
    const html = editor()
    expect(html).toContain('Regras que não mudam')
    for (const value of [
      'uma pessoa clicando em Iniciar',
      'nunca salário, saúde ou desligamento',
      'só quem o servidor libera',
      'só totais, sem nomes',
    ]) {
      expect(html).toContain(value)
    }
  })

  it('loads a draft with its own plan and audience', () => {
    if (!exampleDraft) throw new Error('missing draft')
    const html = editor(exampleDraft)
    expect(html).toContain('>Salvar rascunho</button>')
    expect(html).toMatch(/id="[^"]+-emails" role="combobox"[^>]*><span class="e-select-value">2 e-mails</)
    expect(html).toMatch(/role="radio" aria-checked="true"[^>]*>Times</)
    expect(html).toContain(
      'Cada pessoa recebe 2 e-mails, com 14 dias entre eles, de segunda a sexta, das 9h às 18h.',
    )
  })

  it('explains what blocks saving', () => {
    const base = initialState(phishingExample, null)
    const named = { ...base, name: 'Janeiro' }
    expect(editorProblem(base)).toBe('Dê um nome à campanha.')
    expect(editorProblem(named)).toBeNull()
    expect(editorProblem({ ...named, scenarioKeys: [] })).toBe('Escolha pelo menos uma isca.')
    expect(editorProblem({ ...named, audience: { kind: 'teams', teamIds: [] } })).toBe(
      'Escolha pelo menos um time.',
    )
    expect(editorProblem({ ...named, plan: { ...defaultPlan, sendDays: [] } })).toBe(
      'Escolha pelo menos um dia de envio.',
    )
    expect(editorProblem({ ...named, plan: { ...defaultPlan, startHour: 18, endHour: 9 } })).toBe(
      'O horário final precisa vir depois do inicial.',
    )
    expect(
      editorProblem({ ...named, plan: { ...defaultPlan, emailsPerPerson: 3, gapDays: 14, everyMonths: 1 } }),
    ).toContain('Uma rodada dura 38 dias')
  })

  it('describes the plan in one sentence', () => {
    expect(planSummary(defaultPlan)).toBe(
      'Cada pessoa recebe 1 e-mail, de segunda a sexta, das 9h às 18h. O primeiro sai em até 10 dias. A campanha não se repete.',
    )
    expect(planSummary({ ...defaultPlan, emailsPerPerson: 3, gapDays: 7, everyMonths: 12 })).toContain(
      'A campanha se repete: todo ano.',
    )
    expect(daysPhrase([0, 1, 2, 3, 4, 5, 6])).toBe('todos os dias')
    expect(daysPhrase([6, 2, 4])).toBe('em terça, quinta e sábado')
    expect(planShort({ ...defaultPlan, emailsPerPerson: 2, gapDays: 1 })).toBe('2 e-mails, 1 dia entre eles')
    expect(withOption([1, 3], 2)).toEqual([1, 2, 3])
  })

  it('offers the people who completed the Security track as an audience, with today count', () => {
    const html = renderToStaticMarkup(
      <CampaignEditor
        board={phishingExample}
        campaign={exampleDraft ? { ...exampleDraft, audience: { kind: 'security_trained' } } : null}
        onSaved={() => {}}
        onCancel={() => {}}
      />,
    )
    expect(html).toMatch(/role="radio" aria-checked="true"[^>]*>Concluíram Segurança</)
    expect(html).toContain('Hoje, 18 pessoas ativas concluíram a trilha de Segurança.')
    expect(editor()).toContain('Concluíram Segurança')
    expect(audienceSummary({ kind: 'security_trained' }, phishingExample)).toBe(
      'Quem concluiu a trilha de Segurança',
    )
    expect(phishingBoardSchema.parse(phishingExample).securityTrained).toBe(18)
  })

  it('names the audience with the teams and positions on the board', () => {
    expect(audienceSummary({ kind: 'positions', positionIds: ['position-sdr'] }, phishingExample)).toBe(
      'Cargos: SDR',
    )
    expect(audienceSummary({ kind: 'people', personIds: ['a', 'b'] }, phishingExample)).toBe(
      'Pessoas escolhidas (2)',
    )
  })
})

describe('phishing api', () => {
  it('posts and puts the campaign with its plan, the actions and the test', async () => {
    const call = vi.fn(
      async () =>
        new Response(
          JSON.stringify({ id: 'c1', status: 'running', to: 'x', delivered: true, dryRun: false }),
        ),
    )
    vi.stubGlobal('fetch', call)
    const input = {
      name: 'A',
      scenarioKeys: ['billing-overdue'],
      audience: { kind: 'everyone' as const },
      plan: defaultPlan,
    }
    await saveCampaign(null, input)
    await saveCampaign('c1', input)
    await runCampaignAction('c1', 'start')
    await sendTest('billing-overdue')
    const calls = call.mock.calls as unknown as [string, RequestInit][]
    expect(calls.map(([url, init]) => `${init.method} ${url}`)).toEqual([
      'POST /api/learning/phishing/campaigns',
      'PUT /api/learning/phishing/campaigns/c1',
      'POST /api/learning/phishing/campaigns/c1/start',
      'POST /api/learning/phishing/test',
    ])
    expect(JSON.parse(String(calls[0]?.[1].body))).toMatchObject({ plan: { emailsPerPerson: 1 } })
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
