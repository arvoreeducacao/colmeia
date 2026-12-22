import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { renderSignedIn } from '../../app/test-render.js'
import { fixtureSession } from '../../session/fixture-session.js'
import { buildExampleData, exampleIds } from './api/example-data.js'
import type { MessageKind, OpeningSetup } from './api/schemas.js'
import { feature } from './feature.js'
import {
  changeValue,
  defaultTrialAfter,
  fromQuestionDrafts,
  type SetupOutcome,
  SetupView,
  stagesSubtitle,
  toQuestionDrafts,
  trialChoices,
  workplaceLine,
} from './setup-page.js'

const setup = buildExampleData(new Date(2026, 11, 15, 15, 0)).setups[0] as OpeningSetup
const published: OpeningSetup = { ...setup, draftChanges: null, changes: [], test: null }

const render = (
  props: {
    setup?: OpeningSetup
    busy?: boolean
    failed?: boolean
    outcome?: SetupOutcome | null
    confirming?: boolean
    adding?: boolean
    failure?: string | null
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
        initialAdding={props.adding}
        failure={props.failure}
        onPassRule={() => {}}
        onTest={() => {}}
        onPublish={() => {}}
      />
    </MemoryRouter>,
  )

describe('questions of the application', () => {
  it('turns the editor rows into questions, with options split by comma and empty rows left out', () => {
    expect(toQuestionDrafts(setup.questions)[0]).toEqual({
      id: 'school-sales',
      text: 'Você já vendeu para escolas?',
      options: 'Sim, Não',
      required: true,
    })
    expect(
      fromQuestionDrafts([
        { id: 'a', text: ' Tem CNH? ', options: 'Sim, Não, Sim,  ', required: true },
        { id: 'b', text: '   ', options: '', required: false },
        { id: 'c', text: 'Pretensão salarial', options: '', required: false },
      ]),
    ).toEqual([
      { id: 'a', text: 'Tem CNH?', options: ['Sim', 'Não'], required: true },
      { id: 'c', text: 'Pretensão salarial', options: [], required: false },
    ])
  })

  it('shows the editor only to the people team', () => {
    const withEditor = renderToStaticMarkup(
      <MemoryRouter>
        <SetupView
          setup={setup}
          onPassRule={() => {}}
          onTest={() => {}}
          onPublish={() => {}}
          onQuestions={() => {}}
        />
      </MemoryRouter>,
    )
    expect(withEditor).toContain('Perguntas na candidatura')
    expect(withEditor).toContain('value="Você já vendeu para escolas?"')
    expect(withEditor).toContain('Incluir pergunta')
    expect(render()).not.toContain('Perguntas na candidatura')
  })
})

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

  it('offers only the trials the opening lacks, after any stage but the last', () => {
    const stages = [{ id: 'screening' }, { id: 'sales_call' }, { id: 'conversation' }, { id: 'leader' }]
    expect(trialChoices(stages)).toEqual({
      kinds: ['coding'],
      after: ['screening', 'sales_call', 'conversation'],
    })
    expect(trialChoices([{ id: 'screening' }])).toEqual({ kinds: [], after: [] })
    expect(trialChoices([...stages, { id: 'coding' }]).kinds).toEqual([])
  })

  it('places a new trial after the conversation, or before the last stage', () => {
    expect(defaultTrialAfter(['screening', 'conversation', 'group'])).toBe('conversation')
    expect(defaultTrialAfter(['screening', 'group'])).toBe('group')
    expect(defaultTrialAfter([])).toBe('')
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
    expect(html).toMatch(/role="combobox"[^>]*><span class="e-select-value">nota 7 ou mais</)
    expect(html).toContain('<span class="rc-rule">Joana aprova</span>')
  })

  it('shows what asks for approval, the profile, the test and the changes', () => {
    const html = render()
    expect(html).toContain('Pede sua aprovação')
    expect(html).toContain('Reprovar com devolutiva')
    expect(html).toContain('<ul class="rc-skill-list">')
    expect(html).toMatch(/<li><svg[^>]*aria-hidden="true"[^>]*>.*?<\/svg><span>Ligação fria<\/span><\/li>/)
    expect(html).toContain(
      '<span>Escreve bem no WhatsApp, com mensagem curta e clara para diretores de escola</span>',
    )
    expect(html).not.toContain('<li class="e-chip">')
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
    expect(render({ busy: true })).toMatch(/role="combobox"[^>]*disabled=""/)
    expect(render({ outcome: 'published' })).toContain(
      '<p class="rc-outcome-bar" role="status">Publicado. As próximas candidaturas seguem estas etapas.</p>',
    )
    expect(render({ failed: true })).toContain('role="alert">Não deu certo. Tente de novo.</p>')
  })

  it('offers to add a trial below the stages', () => {
    const html = render()
    expect(html).toMatch(
      /<div class="rc-trial-foot"><button type="button" class="e-btn e-btn-default e-btn-sm">.*Incluir prova<\/button>/,
    )
    expect(html).not.toContain('class="rc-trial-form"')
  })

  it('asks which trial, after which stage and the score to pass', () => {
    const html = render({ adding: true })
    expect(html).toMatch(/<form class="rc-trial-form" aria-labelledby="[^"]+">/)
    expect(html).toContain('A prova entra na hora, sem rascunho.')
    expect(html).toMatch(/role="radiogroup"[^>]*>/)
    expect(html).toContain('>Qual prova</span>')
    expect(html).toMatch(/role="radio" aria-checked="true"[^>]*>.*<b>Ligação simulada<\/b>/)
    expect(html).toContain('<b>Entrevista de código</b>')
    expect(html).toContain('>Entra depois de</label>')
    expect(html).toMatch(/role="combobox"[^>]*><span class="e-select-value">Dinâmica</)
    expect(html).toMatch(/role="combobox"[^>]*><span class="e-select-value">nota 7 ou mais</)
    expect(html).toContain('<button type="submit" class="e-btn e-btn-primary">Incluir</button>')
    expect(html).not.toContain('class="rc-trial-foot"')
  })

  it('lets a trial stage leave the opening and hides the offer when both trials are in', () => {
    const stage = setup.stages[0] as OpeningSetup['stages'][number]
    const withTrials: OpeningSetup = {
      ...published,
      stages: [
        ...setup.stages.slice(0, -1),
        { ...stage, id: 'sales_call', name: 'Ligação simulada' },
        { ...stage, id: 'coding', name: 'Entrevista de código' },
        setup.stages.at(-1) as OpeningSetup['stages'][number],
      ],
    }
    const html = render({ setup: withTrials })
    expect(html).toContain('aria-label="Tirar a etapa Ligação simulada da vaga"')
    expect(html).toContain('aria-label="Tirar a etapa Entrevista de código da vaga"')
    expect(html.match(/class="e-btn e-btn-quiet e-btn-sm rc-trial-remove"/g)).toHaveLength(2)
    expect(html).not.toContain('Incluir prova')
  })

  it('explains a refused trial change', () => {
    expect(render({ failed: true, failure: 'Esta vaga já tem essa prova.' })).toContain(
      'role="alert">Esta vaga já tem essa prova.</p>',
    )
    expect(render({ outcome: 'trialAdded' })).toContain(
      'Prova incluída. As próximas candidaturas passam por ela.',
    )
  })

  it('shows who sends each kind of message, and what this opening changed', () => {
    const standard = { outreach: true, conversation: false, feedback: true }
    const html = (approvalKinds?: readonly MessageKind[]) =>
      renderToStaticMarkup(
        <MemoryRouter>
          <SetupView
            setup={{ ...setup, messageApproval: { now: { ...standard, outreach: false }, standard } }}
            onPassRule={() => {}}
            onTest={() => {}}
            onPublish={() => {}}
            onMessageApproval={() => {}}
            approvalKinds={approvalKinds}
          />
        </MemoryRouter>,
      )
    const people = html()
    expect(people).toContain('Mensagens para candidatos')
    expect(people).toContain('Só nesta vaga. No padrão da empresa, o time de Gente aprova.')
    expect(people.match(/Só nesta vaga\. No padrão/g)).toHaveLength(1)
    expect(people).not.toMatch(/disabled=""[^>]*>A IA manda/)
    expect(html(['outreach']).match(/disabled=""[^>]*>A IA manda/g)).toHaveLength(2)
    expect(render()).not.toContain('Mensagens para candidatos')
  })

  it('offers the three ways the devolutiva reaches the person, with e-mail by default', () => {
    const html = render()
    expect(html).toContain('Como a devolutiva chega')
    expect(html).toContain('Salva na hora, fora do rascunho.')
    expect(html).toMatch(/role="radiogroup"[^>]*class="e-radios rc-feedback-channels"/)
    expect(html).toContain('>Canal da devolutiva</span>')
    expect(html).toMatch(
      /role="radio" aria-checked="true" data-value="email"[^>]*>.*?<b class="rc-feedback-channel-name">Só por e-mail<\/b>/,
    )
    expect(html).toMatch(
      /aria-checked="false" data-value="whatsapp_and_email"[^>]*>.*?<b class="rc-feedback-channel-name">Por WhatsApp e por e-mail<\/b>/,
    )
    expect(html).toMatch(
      /aria-checked="false" data-value="whatsapp_or_email"[^>]*>.*?<b class="rc-feedback-channel-name">Por WhatsApp, se a pessoa tiver<\/b>/,
    )
    expect(html).toContain('A pessoa recebe nos dois. Sem WhatsApp, só o e-mail.')
    expect(html).toContain(
      'O WhatsApp só entrega até 24 horas depois da última mensagem da pessoa. Fora desse prazo, a devolutiva sai por e-mail.',
    )
  })

  it('marks the chosen channel, locks it while saving and reports the change', () => {
    expect(render({ setup: { ...setup, feedbackChannel: 'whatsapp_or_email' } })).toMatch(
      /role="radio" aria-checked="true" data-value="whatsapp_or_email"/,
    )
    expect(render({ busy: true })).toMatch(/data-value="email" tabindex="-1" disabled=""/)
    expect(render({ outcome: 'feedbackChannel' })).toContain(
      'role="status">Canal salvo. As próximas devolutivas desta vaga saem assim.</p>',
    )
  })

  it('opens from the opening page link', () => {
    const html = renderSignedIn(`/openings/${exampleIds.sdrOpening}/setup`, fixtureSession, [feature])
    expect(html).toContain('Carregando')
  })

  it('loads with the header actions and the stages table beside the side column', () => {
    const html = renderSignedIn(`/openings/${exampleIds.sdrOpening}/setup`, fixtureSession, [feature])
    expect(html).toContain('<span aria-current="page">Como esta vaga roda</span>')
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>.*Testar nas últimas 40<\/button>/)
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Publicar<\/button>/)
    expect(html).toContain('<div class="rc-setup rc-setup-loading" role="status" aria-busy="true">')
    expect(html.match(/class="sk-bone rc-bone-select"/g)).toHaveLength(5)
    expect(html).toContain('<div class="rc-setup-side" aria-hidden="true">')
    expect(html).not.toContain('sk-detail')
  })
})
