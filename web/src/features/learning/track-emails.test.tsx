import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderSignedIn } from '../../app/test-render.js'
import { fixtureSession } from '../../session/fixture-session.js'
import { overviewSchema } from './api.js'
import {
  audienceSummary,
  daysPhrase,
  editorProblem,
  moveStep,
  newEmailStep,
  planShort,
  planSummary,
  removeStep,
  withOption,
} from './email-plan.js'
import {
  createTrack,
  defaultEmailPlan,
  EmailRequestError,
  emailBoardSchema,
  errorCode,
  runEmails,
  saveSettings,
  sendTest,
  settingsSchema,
} from './emails-api.js'
import { emailBoardExample, lessonSettingsExample, settingsExample } from './emails-example.js'
import { overviewExample, trackTypesExample } from './example-data.js'
import { feature } from './feature.js'
import { initialState, TrackEditor, typedType, typeOptions } from './track-editor-page.js'
import {
  actionsFor,
  EmailsPanel,
  emailStepTitle,
  emailTiming,
  formatMoment,
  sendingNote,
} from './track-emails.js'
import { TrackView } from './tracks-page.js'

afterEach(() => vi.unstubAllGlobals())

const peopleTeam = { ...fixtureSession, roles: ['employee' as const, 'people_team' as const] }

const pilot = overviewExample.find((track) => track.id === 'piloto-de-janeiro')

const inRouter = (node: React.ReactNode, path = '/tracks') =>
  renderToStaticMarkup(<MemoryRouter initialEntries={[path]}>{node}</MemoryRouter>)

const editor = (settings: Parameters<typeof TrackEditor>[0]['settings'] = null) =>
  renderToStaticMarkup(
    <TrackEditor
      board={emailBoardExample}
      types={trackTypesExample}
      settings={settings}
      onSaved={() => {}}
      onCancel={() => {}}
    />,
  )

describe('tracks with e-mail steps', () => {
  it('opens a new track from the tracks page instead of a separate phishing screen', () => {
    const html = renderSignedIn('/tracks', peopleTeam, [feature])
    expect(html).toContain('href="/tracks/new"')
    expect(html).toContain('Nova trilha')
    expect(html).not.toContain('Iscas de phishing')
    expect(html).not.toContain('href="/tracks/phishing"')
    expect(feature.routes.map((route) => route.path)).not.toContain('tracks/phishing')
    expect(renderSignedIn('/tracks/new', peopleTeam, [feature])).toContain('<h1>Trilhas</h1>')
  })

  it('shows the e-mail steps in order next to the lessons, with the e-mails panel of the track', () => {
    if (!pilot) throw new Error('missing pilot')
    const html = inRouter(<TrackView track={pilot} board={emailBoardExample} />)
    expect(html).toContain('<h2 class="e-model-title">Piloto de janeiro</h2>')
    expect(html).toContain('Isca: Boleto em aberto, Documento para assinar')
    expect(html).toContain('E-mail: Como reconhecer uma isca')
    expect(html).toContain(
      '<span class="lr-kind">isca</span><span class="lr-cases">sai em até 10 dias</span>',
    )
    expect(html).toContain('sai 14 dias depois do anterior')
    expect(html).toContain('href="/tracks/piloto-de-janeiro/edit"')
    expect(html).toContain('Abriram o link')
    expect(html).toContain('>14</dd>')
    expect(html).toContain('próximo envio 16 de dez')
    expect(html).toContain('próxima rodada 15 de mar')
    expect(html).toContain('O envio está desligado no servidor: os e-mails desta trilha ficam só registrados')
    expect(html).toContain('<dt>Registrados</dt>')
    expect(html).not.toContain('<dt>Enviados</dt>')
    expect(html).toContain('<span class="lr-cases lr-step-blocked">não sai: falta o remetente</span>')
    expect(html).toContain(
      '<small class="lr-step-detail">Isca: Boleto em aberto, Documento para assinar</small>',
    )
    expect(html).not.toContain('Ver quem concluiu')
    expect(html).toContain('>Pausar</button>')
    expect(overviewSchema.parse(overviewExample)).toHaveLength(4)
  })

  it('keeps the lessons and the proof for a track without e-mails', () => {
    const [security] = overviewExample
    if (!security) throw new Error('missing example')
    const html = inRouter(<TrackView track={security} board={emailBoardExample} />)
    expect(html).toContain('Ver quem concluiu')
    expect(html).not.toContain('Envios')
  })

  it('says when sending is off, limited to the test list or real', () => {
    const sending = emailBoardExample.sending
    expect(sendingNote(sending)).toContain('desligado')
    expect(sendingNote({ ...sending, enabled: true, testOnly: true })).toContain('lista de teste')
    expect(sendingNote({ ...sending, enabled: true })).toContain('de verdade')
    expect(
      emailStepTitle(
        { id: 'x', title: '', kind: 'email', email: { type: 'bait', scenarioKeys: ['invoice_due'] } },
        undefined,
      ),
    ).toBe('Isca')
  })

  it('offers the next actions for each status of the e-mails', () => {
    expect(actionsFor('idle')).toEqual(['start'])
    expect(actionsFor('running')).toEqual(['pause', 'finish'])
    expect(actionsFor('paused')).toEqual(['resume', 'finish'])
    expect(actionsFor('finished')).toEqual(['start'])
  })

  it('hides the funnel before the e-mails start', () => {
    if (!pilot?.emails) throw new Error('missing pilot')
    const html = renderToStaticMarkup(
      <EmailsPanel
        trackId="pilot"
        emails={{ ...pilot.emails, status: 'idle', nextSendAt: null, nextRoundAt: null }}
        sending={emailBoardExample.sending}
        afterLessons={false}
        onChanged={() => {}}
      />,
    )
    expect(html).not.toContain('ph-funnel')
    expect(html).toContain('Desligados')
    expect(html).toContain('>Iniciar envios</button>')
  })

  it('tells when an e-mail waits for the lessons before it', () => {
    const track = {
      units: [
        {
          steps: [
            { id: 'one', title: 'Um', kind: 'judge' as const, cases: 1 },
            {
              id: 'mail',
              title: 'Isca',
              kind: 'email' as const,
              email: { type: 'bait' as const, scenarioKeys: [] },
            },
          ],
        },
      ],
    } as Parameters<typeof emailTiming>[0]
    expect(emailTiming(track, 'mail', defaultEmailPlan)).toBe(
      'sai quando a pessoa termina as lições antes dele',
    )
  })

  it('formats the next send in the company time zone', () => {
    expect(formatMoment('2026-12-16T14:20:00.000Z')).toBe('16 de dez, 11:20')
  })
})

describe('track editor', () => {
  it('offers the types and a new one only when the name is new', () => {
    const created = typedType(trackTypesExample, '  Ação  de março ')
    expect(created).toEqual({ value: 'new:Ação de março', label: 'Criar o tipo "Ação de março"' })
    expect(typedType(trackTypesExample, 'reunioes de r3')).toBeNull()
    expect(typeOptions(trackTypesExample, 'new:Ação de março').at(-1)?.label).toBe('Ação de março')
    expect(typeOptions(trackTypesExample, 'onboarding')).toHaveLength(4)
    expect(editor()).toContain('Desenvolvimento')
  })

  it('starts a new track with one bait of the ready scenarios, the default plan and everyone', () => {
    const state = initialState(emailBoardExample, null)
    expect(state.plan).toEqual(defaultEmailPlan)
    expect(state.audience).toEqual({ kind: 'everyone' })
    expect(state.units[0]?.steps).toEqual([
      {
        id: 'bait-1',
        kind: 'email',
        title: 'Isca 1',
        email: {
          type: 'bait',
          scenarioKeys: ['billing-overdue', 'document-to-sign', 'account-password-expiring'],
        },
      },
    ])
    const html = editor()
    expect(html).toContain('Nova trilha')
    expect(html).toContain('>Criar trilha</button>')
    expect(html).not.toContain('Entrega retida')
    expect(html).toContain('Mandar um teste para mim')
    expect(html).toMatch(/role="combobox"[^>]*id="[^"]+-repeat"[^>]*><span class="e-select-value">30 dias</)
    expect(html).toMatch(
      /role="combobox"[^>]*id="[^"]+-recurrence"[^>]*><span class="e-select-value">Não repete</,
    )
    expect(html).toMatch(/aria-label="Segunda" type="button" role="checkbox" aria-checked="true"/)
    expect(html).toMatch(/aria-label="Sábado" type="button" role="checkbox" aria-checked="false"/)
    expect(html).toMatch(/role="combobox"[^>]*disabled=""[^>]*id="[^"]+-gap"/)
    expect(html).not.toContain('Obrigatória')
  })

  it('shows the safety rules as fixed chips, never as fields', () => {
    const html = editor()
    expect(html).toContain('Regras que não mudam')
    for (const value of [
      'uma pessoa clicando em Iniciar envios',
      'nunca salário, saúde ou desligamento',
      'só quem o servidor libera',
      'só totais, sem nomes',
    ]) {
      expect(html).toContain(value)
    }
  })

  it('loads the e-mail steps of a track, the plain e-mail text and the audience', () => {
    const html = editor(settingsExample)
    expect(html).toContain('>Salvar</button>')
    expect(html).toMatch(/role="radio" aria-checked="true"[^>]*>Times</)
    expect(html).toContain('Como reconhecer uma isca')
    expect(html).toContain(
      'Antes de clicar, confira o endereço de quem mandou.\n\nNa dúvida, pergunte ao time de segurança.',
    )
    expect(html).toContain('Este passo só sai quando o servidor tiver um remetente para e-mails simples.')
    expect(html).toContain(
      'Cada pessoa recebe 2 e-mails, com 14 dias entre eles, de segunda a sexta, das 9h às 18h.',
    )
    expect(html).toContain('aria-label="Subir Isca 1"')
  })

  it('keeps the lessons read only and locks the e-mails while they run', () => {
    const html = editor(lessonSettingsExample)
    expect(html).toContain('<h3 class="pe-unit-title">E-mail que morde</h3>')
    expect(html).toContain('Quem mandou de verdade')
    expect(html).toContain('Obrigatória')
    expect(html).toContain('Encerre os envios para mudar os e-mails, as regras ou o público.')
    expect(html).not.toContain('Concluíram Segurança')
    expect(html).toMatch(/disabled=""><svg(?:(?!<button)[\s\S])*?<\/svg>Adicionar isca/)
    expect(html).toContain('Um e-mail depois de lições só sai quando a pessoa termina essas lições.')
  })

  it('explains what blocks saving', () => {
    const base = initialState(emailBoardExample, null)
    const named = { ...base, title: 'Janeiro' }
    const bait = named.units[0]?.steps[0]
    if (bait?.kind !== 'email') throw new Error('missing bait')
    const withSteps = (steps: (typeof bait)[]) => ({
      ...named,
      units: [{ id: 'emails', title: 'E-mails', steps }],
    })
    expect(editorProblem(base, false)).toBe('Dê um nome à trilha.')
    expect(editorProblem(named, false)).toBeNull()
    expect(editorProblem(withSteps([]), false)).toBe('Adicione pelo menos um e-mail.')
    expect(editorProblem(withSteps([]), true)).toBeNull()
    expect(editorProblem(withSteps([{ ...bait, email: { type: 'bait', scenarioKeys: [] } }]), false)).toBe(
      'Escolha pelo menos uma isca em cada passo de isca.',
    )
    expect(
      editorProblem(withSteps([{ ...bait, email: { type: 'plain', subject: 'Oi', body: [] } }]), false),
    ).toBe('Escreva o assunto e o texto de cada e-mail.')
    expect(editorProblem({ ...named, audience: { kind: 'teams', teamIds: [] } }, false)).toBe(
      'Escolha pelo menos um time.',
    )
    expect(editorProblem({ ...named, plan: { ...defaultEmailPlan, sendDays: [] } }, false)).toBe(
      'Escolha pelo menos um dia de envio.',
    )
    expect(editorProblem({ ...named, plan: { ...defaultEmailPlan, startHour: 18, endHour: 9 } }, false)).toBe(
      'O horário final precisa vir depois do inicial.',
    )
    expect(
      editorProblem(
        {
          ...withSteps([bait, { ...bait, id: 'b' }, { ...bait, id: 'c' }]),
          plan: { ...defaultEmailPlan, everyMonths: 1 },
        },
        false,
      ),
    ).toContain('Uma rodada dura 38 dias')
  })

  it('adds, moves and removes e-mail steps without touching the lessons', () => {
    const units = lessonSettingsExample.units
    const added = [
      { ...units[0], steps: [...(units[0]?.steps ?? []), newEmailStep(units, 'plain', [])] },
    ] as typeof units
    expect(added[0]?.steps.map((step) => step.id)).toEqual([
      'email-sender',
      'email-urgency',
      'bait-1',
      'email-1',
    ])
    const moved = moveStep(added, 'email', 'email-1', -1)
    expect(moved[0]?.steps.map((step) => step.id)).toEqual([
      'email-sender',
      'email-urgency',
      'email-1',
      'bait-1',
    ])
    expect(moveStep(moved, 'email', 'email-sender', -1)).toEqual(moved)
    expect(removeStep(moved, 'bait-1')[0]?.steps.map((step) => step.id)).toEqual([
      'email-sender',
      'email-urgency',
      'email-1',
    ])
  })

  it('describes the plan in one sentence and names the audience', () => {
    expect(planSummary(defaultEmailPlan, 1)).toBe(
      'Cada pessoa recebe 1 e-mail, de segunda a sexta, das 9h às 18h. O primeiro sai em até 10 dias. Os envios não se repetem.',
    )
    expect(planSummary({ ...defaultEmailPlan, gapDays: 7, everyMonths: 12 }, 3)).toContain(
      'Os envios se repetem: todo ano.',
    )
    expect(daysPhrase([0, 1, 2, 3, 4, 5, 6])).toBe('todos os dias')
    expect(daysPhrase([6, 2, 4])).toBe('em terça, quinta e sábado')
    expect(planShort({ ...defaultEmailPlan, gapDays: 1 }, 2)).toBe('2 e-mails, 1 dia entre eles')
    expect(withOption([1, 3], 2)).toEqual([1, 2, 3])
    expect(audienceSummary({ kind: 'security_trained' }, emailBoardExample)).toBe(
      'Quem concluiu a trilha de Segurança',
    )
    expect(audienceSummary({ kind: 'leaders' }, emailBoardExample)).toBe('Lideranças')
    expect(audienceSummary({ kind: 'positions', positionIds: ['position-sdr'] }, emailBoardExample)).toBe(
      'Cargos: SDR',
    )
    expect(audienceSummary({ kind: 'people', personIds: ['a', 'b'] }, emailBoardExample)).toBe(
      'Pessoas escolhidas (2)',
    )
  })

  it('offers the people who completed the Security track as an audience, with today count', () => {
    const html = editor({ ...settingsExample, audience: { kind: 'security_trained' } })
    expect(html).toMatch(/role="radio" aria-checked="true"[^>]*>Concluíram Segurança</)
    expect(html).toContain('Hoje, 18 pessoas ativas concluíram a trilha de Segurança.')
    expect(emailBoardSchema.parse(emailBoardExample).securityTrained).toBe(18)
    expect(settingsSchema.parse(lessonSettingsExample).locked).toBe(true)
  })
})

describe('track e-mails api', () => {
  it('creates a track, saves its settings, runs its e-mails and sends a test', async () => {
    const call = vi.fn(
      async () =>
        new Response(
          JSON.stringify({ id: 'pilot', status: 'running', to: 'x', delivered: true, dryRun: false }),
        ),
    )
    vi.stubGlobal('fetch', call)
    const input = {
      title: 'A',
      audience: { kind: 'everyone' as const },
      emailPlan: defaultEmailPlan,
      steps: [],
    }
    await createTrack(input)
    await saveSettings('pilot', { ...input, required: false, units: [] })
    await runEmails('pilot', 'start')
    await sendTest('billing-overdue')
    const calls = call.mock.calls as unknown as [string, RequestInit][]
    expect(calls.map(([url, init]) => `${init.method} ${url}`)).toEqual([
      'POST /api/learning/tracks',
      'PUT /api/learning/tracks/pilot/settings',
      'POST /api/learning/tracks/pilot/emails/start',
      'POST /api/learning/emails/test',
    ])
    expect(JSON.parse(String(calls[0]?.[1].body))).toMatchObject({ emailPlan: { windowDays: 10 } })
  })

  it('turns the server error into a code the page can explain', async () => {
    vi.stubGlobal(
      'fetch',
      async () => new Response(JSON.stringify({ error: 'emails_running' }), { status: 409 }),
    )
    const error = await runEmails('pilot', 'start').catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(EmailRequestError)
    expect(errorCode(error)).toBe('emails_running')
    vi.stubGlobal('fetch', async () => new Response('oops', { status: 500 }))
    expect(errorCode(await sendTest('x').catch((caught: unknown) => caught))).toBe('failed')
    expect(errorCode(new Error('x'))).toBe('failed')
  })
})
