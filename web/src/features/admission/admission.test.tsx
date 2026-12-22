import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { OUTSIDE_IMPORT } from '../../../../src/flows/model.js'
import { exampleOrg } from '../../../../src/org/fixtures.js'
import { renderSignedIn } from '../../app/test-render.js'
import { fixtureSession } from '../../session/fixture-session.js'
import type { Session } from '../../session/session.js'
import { exampleOwnLinks } from '../quick-links/example.js'
import { type AdmissionData, AdmissionView } from './admission-page.js'
import { AdmissionsTable, filterAdmissions, payrollFilter, sortAdmissions } from './admissions-page.js'
import {
  answerCheckin,
  approveJourneyStep,
  bookedMeetings,
  loadDocuments,
  loadRecord,
  newLink,
  openDocument,
  runStep,
  type StepView,
  saveRecord,
} from './api.js'
import type { Directory } from './directory.js'
import { EmailView } from './email-page.js'
import { emailState } from './emails.js'
import {
  admissionListExample,
  admissionViewExample,
  documentsExample,
  exampleRequestIds,
  journeyExample,
  recordExample,
} from './example-data.js'
import { feature, onJourney } from './feature.js'
import { HandoffText, handoffText } from './handoff-text.js'
import { completeValues, JourneyScreen } from './journey-page.js'
import { journeyDraft, markedParts, sentLine, templateLink, unfinished } from './journey-step.js'
import { changedFields } from './record-form.js'
import { commandsOf, leadsDecision, StepActions } from './step-actions.js'
import {
  arrivalTitle,
  groupByDay,
  handoffDraft,
  phases,
  progress,
  recordGap,
  stepNote,
  toneOf,
  weekItems,
} from './view.js'

const directory: Directory = {
  people: exampleOrg.people.map((person) => ({ id: person.id, name: person.name })),
  teams: exampleOrg.teams.map((team) => ({ id: team.id, name: team.name })),
  positions: exampleOrg.positions.map((position) => ({ id: position.id, title: position.title })),
  seniorities: [],
}

const dataOf = (requestId: string): AdmissionData => ({
  view: admissionViewExample(requestId),
  record: recordExample(requestId),
  documents: documentsExample(requestId),
  directory,
})

const render = (data: AdmissionData, today: string, phase?: string) =>
  renderToStaticMarkup(
    <MemoryRouter initialEntries={[phase ? `/?phase=${phase}` : '/']}>
      <AdmissionView data={data} today={today} onChanged={() => {}} />
    </MemoryRouter>,
  )

const reply = (status: number, body: unknown = {}, type = 'application/json') =>
  (async () =>
    new Response(typeof body === 'string' ? body : JSON.stringify(body), {
      status,
      headers: { 'content-type': type },
    })) as unknown as typeof fetch

describe('admission screen', () => {
  it('shows the menu entry to the people team, payroll and admins only', () => {
    const peopleTeam: Session = { ...fixtureSession, roles: ['employee', 'people_team'] }
    expect(renderSignedIn('/admissions', peopleTeam, [feature])).toContain('href="/admissions"')
    const payroll: Session = { ...fixtureSession, roles: ['employee', 'payroll'] }
    const payrollHtml = renderSignedIn('/admissions', payroll, [feature])
    expect(payrollHtml).toContain('href="/admissions"')
    expect(payrollHtml).toContain(' · DP</span>')
    expect(renderSignedIn('/admissions', peopleTeam, [feature])).toContain(' · Gente</span>')
    const employee: Session = { ...fixtureSession, roles: ['employee'] }
    expect(renderSignedIn('/admissions', employee, [feature])).not.toContain('href="/admissions"')
  })

  it('lists open admissions first, with the start date and the state', () => {
    const { requests } = admissionListExample()
    const closed = { ...requests[0], id: 'closed', status: 'done', closedAt: '2026-01-01T00:00:00Z' } as const
    expect(sortAdmissions([closed, ...requests])[2]?.id).toBe('closed')
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <AdmissionsTable requests={requests} />
      </MemoryRouter>,
    )
    expect(html).toContain(`href="/admissions/${exampleRequestIds.arriving}"`)
    expect(html).toContain('Aurora Lins')
    expect(html).toContain('sem data')
    expect(renderToStaticMarkup(<AdmissionsTable requests={[]} />)).toContain('Nenhuma admissão aberta')
  })

  it('finds an admission by name and splits open from closed', () => {
    const { requests } = admissionListExample()
    const closed = { ...requests[0], id: 'closed', status: 'done', closedAt: '2026-01-01T00:00:00Z' } as const
    const all = [closed, ...requests]
    expect(filterAdmissions(all, { query: 'AURORA', state: 'all' }).map((request) => request.id)).toContain(
      exampleRequestIds.arriving,
    )
    expect(filterAdmissions(all, { query: '', state: 'closed' }).map((request) => request.id)).toEqual([
      'closed',
    ])
    expect(filterAdmissions(all, { query: '', state: 'open' })).toHaveLength(requests.length)
    const none = renderToStaticMarkup(
      <MemoryRouter>
        <AdmissionsTable requests={all} initialFilter={{ query: 'zzzz', state: 'all' }} />
      </MemoryRouter>,
    )
    expect(none).toContain('Nenhuma admissão com esses filtros.')
    expect(none).toContain('Buscar pessoa')
  })

  it('opens on what waits for the DP when the DP reads the list, and keeps the rest one tab away', () => {
    const { requests } = admissionListExample()
    const closed = {
      ...requests[0],
      id: 'closed',
      status: 'done',
      closedAt: '2026-01-01T00:00:00Z',
      waitingOn: ['payroll'],
    } as const
    const all = [closed, ...requests]
    expect(filterAdmissions(all, payrollFilter).map((request) => request.id)).toEqual([
      exampleRequestIds.arriving,
    ])
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <AdmissionsTable requests={all} payroll />
      </MemoryRouter>,
    )
    expect(html).toContain('Do DP')
    expect(html).toContain('Aurora Lins')
    expect(html).not.toContain('Benício Prado')
    expect(html).not.toContain('Limpar filtros')
    expect(html).toContain('1 admissão')
    expect(html).toMatch(/<span class="adm-list-status">.*?e-dot warn.*?Exame admissional até [^<]+<\/span>/)
    expect(html).not.toContain('Mensagem de boas-vindas até')
    const people = renderToStaticMarkup(
      <MemoryRouter>
        <AdmissionsTable requests={all} />
      </MemoryRouter>,
    )
    expect(people).not.toContain('Do DP')
    expect(people).toContain('Benício Prado')
    const nothing = renderToStaticMarkup(
      <MemoryRouter>
        <AdmissionsTable requests={requests.map((request) => ({ ...request, waitingOn: [] }))} payroll />
      </MemoryRouter>,
    )
    expect(nothing).toContain(
      'Nenhuma admissão esperando o DP agora. As outras estão em <button type="button" class="adm-list-switch">Todas</button>.',
    )
  })

  it('asks Gente for the missing leader right in the step, without text to copy', () => {
    const data = dataOf(exampleRequestIds.arriving)
    const step = data.view.steps.find((candidate) => candidate.key === 'leader_brief')
    if (!step) throw new Error('missing step')
    expect(recordGap(step)).toBe('leader')
    expect(recordGap({ ...step, status: 'done' })).toBeNull()
    expect(handoffDraft(step)).toBeNull()
    expect(toneOf({ ...step, owner: 'agent' })).toBe('attention')
    const html = render(data, '2027-01-20', 'before')
    expect(html).toContain('Escolha aqui, e o aviso sai sozinho para a liderança.')
    expect(html).toContain('class="adm-gap"')
  })

  it('shows the IT request text the AI prepared, with a copy button, until someone marks it done', () => {
    const draft = {
      title: 'Contas para Aurora Lins, início em 1/2',
      body: 'Aurora Lins começa em 1/2.\nCriar: e-mail e Slack.',
    }
    const base = {
      ...dataOf(exampleRequestIds.arriving).view.steps[0],
      owner: 'agent' as const,
      approval: 'people_team' as const,
      status: 'waiting' as const,
      canAct: false,
      canDecide: true,
      output: { draft, sentAt: null },
    }
    if (!base.key) throw new Error('missing step')
    expect(handoffDraft(base)).toEqual(draft)
    expect(handoffDraft({ ...base, output: { draft, sentAt: '2027-01-20T12:00:00Z' } })).toBeNull()
    expect(handoffDraft({ ...base, status: 'done' })).toBeNull()
    expect(handoffDraft({ ...base, output: { draft: 'Olá, {nome}' } })).toBeNull()
    expect(toneOf(base)).toBe('attention')
    expect(toneOf({ ...base, output: null })).toBe('agent')
    expect(commandsOf(base)).toEqual(['complete'])
    expect(commandsOf({ ...base, canDecide: false })).toEqual([])
    expect(handoffText(draft)).toBe(`${draft.title}\n\n${draft.body}`)
    const html = renderToStaticMarkup(<HandoffText draft={draft} />)
    expect(html).toContain('Texto pronto para mandar')
    expect(html).toContain('Contas para Aurora Lins, início em 1/2')
    expect(html).toContain('Criar: e-mail e Slack.')
    expect(html).toContain('Copiar texto')
    expect(html).toContain('class="e-btn e-btn-default e-btn-sm')
    expect(leadsDecision(base)).toBe(true)
    const done = renderToStaticMarkup(
      <StepActions requestId="request-1" step={base} onChanged={() => {}} lead />,
    )
    expect(done).toMatch(/class="e-btn e-btn-primary e-btn-sm[^"]*"[^>]*>Marcar como feito</)
    const later = renderToStaticMarkup(<StepActions requestId="request-1" step={base} onChanged={() => {}} />)
    expect(later).toMatch(/class="e-btn e-btn-default e-btn-sm[^"]*"[^>]*>Marcar como feito</)
  })

  it('tells when the person arrives and how many steps are ready', () => {
    const data = dataOf(exampleRequestIds.arriving)
    const start = data.view.request.anchorDate as string
    const html = render(data, '2026-01-05')
    expect(html).toContain('Aurora chega em')
    expect(html).toContain('<b>4 de 40</b>')
    expect(html).toContain('Analista de Dados · time Dados · com Ícaro Nogueira')
    expect(arrivalTitle('Aurora', start, start)).toBe('Aurora chega hoje')
    expect(arrivalTitle('Aurora', null, start)).toBe('Aurora ainda sem data de início')
  })

  it('counts only the steps in the plan, so a step left out of the plan is not ready', () => {
    expect(
      progress([{ status: 'done' }, { status: 'skipped' }, { status: 'skipped' }, { status: 'pending' }]),
    ).toEqual({ done: 1, total: 2, skipped: 2 })
  })

  it('says a step left out by the import is outside the plan of this admission, and explains the count', () => {
    const data = dataOf(exampleRequestIds.arriving)
    const [first, ...rest] = data.view.steps
    if (!first) throw new Error('no step in the example')
    const outside = { ...first, status: 'skipped', note: OUTSIDE_IMPORT } as const
    expect(stepNote(outside)).toBe('Fora do plano desta admissão.')
    expect(stepNote({ status: 'skipped', note: 'Sem mudança de salário.' })).toBe('Sem mudança de salário.')
    const html = render({ ...data, view: { ...data.view, steps: [outside, ...rest] } }, '2026-01-05')
    expect(html).toContain('Fora do plano desta admissão.')
    expect(html).not.toContain(OUTSIDE_IMPORT)
    expect(html).toContain('aria-label="Como o número é contado"')
    expect(html).toContain('1 etapa fora do plano aparece na lista, mas não entra no número.')
  })

  it('tells someone who only follows the admission that the record and documents stay with the people team', () => {
    const data = dataOf(exampleRequestIds.arriving)
    const follows = renderToStaticMarkup(
      <MemoryRouter>
        <AdmissionView
          data={{ ...data, record: null, documents: null }}
          today="2026-01-05"
          onChanged={() => {}}
          followsOnly
        />
      </MemoryRouter>,
    )
    expect(follows).toContain('A ficha e os documentos ficam com Gente.')
    expect(render(data, '2026-01-05')).not.toContain('A ficha e os documentos ficam com Gente.')
  })

  it('groups the steps by phase and shows the note of each step', () => {
    const data = dataOf(exampleRequestIds.arriving)
    expect(phases(data.view.steps).map((group) => group.phase)).toEqual(['before', 'first_day', 'after'])
    expect(progress(data.view.steps)).toMatchObject({ done: 4, total: 40 })
    const html = render(data, '2026-01-05')
    expect(html).toContain('O que mais acontece antes')
    expect(html).toContain('6 de 7 documentos. Falta o comprovante de endereço dos últimos 3 meses.')
    expect(html).toContain('Gente aprova')
  })

  it('puts the booked first week on the side, with the host and the moved meeting', () => {
    const data = dataOf(exampleRequestIds.arriving)
    const step = data.view.steps.find((candidate) => candidate.key === 'first_week')
    const items = weekItems(step, bookedMeetings(step?.output), data.view.request.anchorDate)
    expect(items.map((item) => item.time)).toEqual([
      '09:00',
      '10:00',
      '11:30',
      '10:00',
      '14:00',
      '10:00',
      '10:00',
      '16:00',
    ])
    expect(groupByDay(items)).toHaveLength(5)
    const html = render(data, '2026-01-05')
    expect(html).toContain('marcada pela IA')
    expect(html).toContain('com Joana Prates')
    expect(html).toContain('a IA mudou de 11:00, havia outra reunião')
  })

  it('shows the planned meetings before the agent books them', () => {
    const data = dataOf(exampleRequestIds.proposed)
    const html = render(data, '2026-01-05')
    expect(html).toContain('a IA marca com a data de início')
    expect(html).toContain('Café com a liderança')
    expect(html).toContain('com a liderança')
  })

  it('opens the record form while the record waits for the approval', () => {
    const html = render(dataOf(exampleRequestIds.proposed), '2026-01-05')
    expect(html).toContain('Cadastro proposto pela IA')
    expect(html).toContain('Falta o cargo e a data de início.')
    expect(html).toContain('Aprovar o cadastro')
    expect(html).toContain('ainda sem data de início')
    expect(render(dataOf(exampleRequestIds.arriving), '2026-01-05')).not.toContain(
      'Cadastro proposto pela IA',
    )
  })

  it('sends only the fields that changed', () => {
    const { record } = recordExample(exampleRequestIds.proposed)
    expect(changedFields(record, { ...record, startDate: '2026-02-02' })).toEqual({ startDate: '2026-02-02' })
    expect(changedFields(record, record)).toEqual({})
  })

  it('offers the right action for each step state', () => {
    const steps = admissionViewExample(exampleRequestIds.arriving).steps
    const step = steps.find((candidate) => candidate.key === 'contract')
    if (!step) throw new Error('contract step missing')
    expect(commandsOf({ ...step, status: 'waiting' })).toEqual(['complete'])
    expect(commandsOf({ ...step, status: 'failed' })).toEqual(['retry'])
    expect(commandsOf({ ...step, status: 'waiting', canAct: false })).toEqual([])
    expect(
      commandsOf({
        ...step,
        owner: 'agent',
        status: 'waiting',
        definition: { ...step.definition, action: 'send_contract' },
      }),
    ).toEqual(['complete'])
    const accounts = steps.find((candidate) => candidate.key === 'accounts')
    if (accounts) expect(commandsOf({ ...accounts, owner: 'agent', status: 'waiting' })).toEqual([])
    const record = steps.find((candidate) => candidate.key === 'record')
    if (!record) throw new Error('record step missing')
    expect(commandsOf({ ...record, status: 'awaiting_approval' })).toEqual(['approve'])
    expect(commandsOf({ ...record, status: 'awaiting_approval', canDecide: false })).toEqual([])
    expect(toneOf({ status: 'waiting', owner: 'agent' })).toBe('agent')
    expect(toneOf({ status: 'waiting', owner: 'people_team' })).toBe('attention')
  })

  it('lists each document with its state and marks the health one', () => {
    const html = render(dataOf(exampleRequestIds.arriving), '2026-01-05')
    expect(html).toContain('Documentos da pessoa')
    expect(html).toContain('recusado')
    expect(html).toContain('O documento está vencido.')
    expect(html).toContain('Exame admissional (ASO)</b><span class="e-chip adm-chip">saúde</span>')
    expect(html).toContain('Gerar novo link')
  })

  it('shows the documents table and the new link by the state of the documents step', () => {
    const data = dataOf(exampleRequestIds.arriving)
    const withDocuments = (status: string, received = true) =>
      ({
        ...data,
        documents: received
          ? data.documents
          : data.documents?.map((document) => ({ ...document, status: 'requested', issue: null })),
        view: {
          ...data.view,
          steps: data.view.steps.map((step) =>
            step.definition.action === 'request_documents' ? { ...step, status } : step,
          ),
        },
      }) as AdmissionData
    const waiting = render(withDocuments('waiting'), '2026-01-05')
    expect(waiting).toContain('Documentos da pessoa')
    expect(waiting).toContain('Gerar novo link')
    const done = render(withDocuments('done'), '2026-01-05')
    expect(done).toContain('Documentos da pessoa')
    expect(done).not.toContain('Gerar novo link')
    const skippedWithFiles = render(withDocuments('skipped'), '2026-01-05')
    expect(skippedWithFiles).toContain('Documentos da pessoa')
    expect(skippedWithFiles).not.toContain('Gerar novo link')
    const skipped = render(withDocuments('skipped', false), '2026-01-05')
    expect(skipped).not.toContain('Documentos da pessoa')
    expect(skipped).not.toContain('Gerar novo link')
  })
})

describe('admission client', () => {
  const requestId = exampleRequestIds.arriving

  it('says only payroll reads a health document when the API answers 403', async () => {
    expect(await openDocument(requestId, 'medical_exam', reply(403), undefined)).toEqual({
      status: 'payroll_only',
    })
    expect(await openDocument(requestId, 'cpf', reply(404), undefined)).toEqual({ status: 'missing' })
    const ok = await openDocument(requestId, 'cpf', reply(200, 'pdf', 'application/pdf'), undefined)
    expect(ok.status).toBe('ok')
  })

  it('hides the record and the documents from someone the API refuses', async () => {
    vi.stubGlobal('fetch', reply(403))
    try {
      expect(await loadRecord(requestId, new AbortController().signal)).toBeNull()
      expect(await loadDocuments(requestId, new AbortController().signal)).toBeNull()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('uses the example file only when the dev server has no API', async () => {
    const example = async () => ({ status: 'payroll_only' }) as const
    expect(await openDocument(requestId, 'x', reply(200, '<html>', 'text/html'), example)).toEqual({
      status: 'payroll_only',
    })
    expect(await openDocument(requestId, 'x', reply(404), example)).toEqual({ status: 'missing' })
  })

  it('calls the flows step route and the admission routes', async () => {
    const calls: { url: string; method: string; body: string }[] = []
    const view = admissionViewExample(requestId)
    const record = recordExample(exampleRequestIds.proposed)
    const fetcher = (async (url: string, init: RequestInit) => {
      calls.push({ url, method: init.method ?? 'GET', body: String(init.body) })
      const body = url.endsWith('/link')
        ? { link: 'https://example.com/x' }
        : url.endsWith('/record')
          ? record
          : view
      return new Response(JSON.stringify(body), { status: 200 })
    }) as unknown as typeof fetch
    await runStep(requestId, 'record', 'approve', fetcher)
    await saveRecord(requestId, { startDate: '2026-02-02' }, fetcher)
    await newLink(requestId, fetcher)
    expect(calls).toEqual([
      { url: `/api/flows/requests/${requestId}/steps/record/approve`, method: 'POST', body: '{}' },
      { url: `/api/admission/${requestId}/record`, method: 'PUT', body: '{"startDate":"2026-02-02"}' },
      { url: `/api/admission/${requestId}/link`, method: 'POST', body: '{}' },
    ])
  })
})

describe('integration journey screen', () => {
  const renderJourney = (journey: ReturnType<typeof journeyExample>) =>
    renderToStaticMarkup(
      <MemoryRouter>
        <JourneyScreen journey={journey} onChanged={() => {}} />
      </MemoryRouter>,
    )

  it('shows the open check-in and the messages the person got', () => {
    const html = renderJourney(journeyExample())
    expect(html).toContain('Check-in da primeira semana')
    expect(html).toContain('Como você está se sentindo neste começo?')
    expect(html).toContain('O que ajudaria você agora?')
    expect(html).toContain('Enviar respostas')
    expect(html).toContain('Boas-vindas no dia da chegada')
    expect(html.indexOf('Letramento racial')).toBeLessThan(html.indexOf('Boas-vindas no dia da chegada'))
  })

  it('says the journey has not started when there is nothing yet', () => {
    const html = renderJourney({ ...journeyExample(), messages: [], checkins: [] })
    expect(html).toContain('Nada por aqui ainda')
    expect(html).not.toContain('Enviar respostas')
  })

  it('asks for every scale answer before sending', () => {
    const { questions } = journeyExample()
    expect(completeValues(questions, { feeling: 3, clarity: 4 })).toBe(false)
    expect(completeValues(questions, { feeling: 3, clarity: 4, welcome: 5 })).toBe(true)
  })

  it('posts the answers to the person check-in', async () => {
    const calls: { url: string; body: unknown }[] = []
    const fetcher = (async (url: string, init: RequestInit) => {
      calls.push({ url, body: JSON.parse(String(init.body)) })
      return new Response(JSON.stringify({ ok: true }), { status: 200 })
    }) as unknown as typeof fetch
    await answerCheckin('r-1', 'journey_week_checkin', { values: { feeling: 4 }, text: null }, fetcher)
    expect(calls).toEqual([
      {
        url: '/api/admission/me/checkins/r-1/journey_week_checkin',
        body: { values: { feeling: 4 }, text: null },
      },
    ])
  })

  it('opens the check-in page for any signed in person', () => {
    expect(feature.routes?.some((route) => route.path === 'me/integration')).toBe(true)
  })

  it('shows the first-month journey as a list with the message behind a link', () => {
    const data = dataOf(exampleRequestIds.arrived)
    const html = render(data, new Date().toISOString().slice(0, 10), 'first_days')
    expect(html).toContain('Check-in da primeira semana')
    expect(html).toContain('Letramento racial')
    expect(html.match(/Ver mensagem/g)).toHaveLength(1)
    expect(html).toContain('Esconder mensagem')
    expect(html).toContain('class="adm-draft e-ai-draft"')
    expect(html).toContain('Texto da IA')
    expect(html).toContain('<mark>[cole aqui o link dos vídeos]</mark>')
    expect(html).toContain('Aprovar e mandar')
    expect(html).toContain('Completar o modelo')
    expect(html).toContain('class="adm-step adm-blocked"')
    expect(html).toContain('class="adm-step adm-attention"')
    const link = templateLink(data.view.template?.id ?? '', 'Vídeos de onboarding')
    expect(html).toContain(`href="${link.replaceAll('&', '&amp;')}"`)
  })

  it('marks the parts to replace and tells when a message went out', () => {
    expect(markedParts('Oi! [cole aqui o link] e fim.')).toEqual([
      { text: 'Oi! ', mark: false, start: 0 },
      { text: '[cole aqui o link]', mark: true, start: 4 },
      { text: ' e fim.', mark: false, start: 22 },
    ])
    const step = {
      definition: { ...dataOf(exampleRequestIds.arrived).view.steps[0]?.definition, action: 'nudge_leader' },
      output: { draft: 'Oi', sentAt: '2027-02-01T13:42:00.000Z' },
    } as unknown as StepView
    expect(
      sentLine(step, { person: 'Aurora', leader: 'Ícaro' }, new Date('2027-02-01T13:42:30.000Z')),
    ).toEqual({
      text: 'Mandou para Ícaro às 10:42',
      fresh: true,
    })
    expect(
      sentLine(step, { person: 'Aurora', leader: 'Ícaro' }, new Date('2027-02-02T13:42:30.000Z'))?.fresh,
    ).toBe(false)
  })

  it('reads the draft only of a journey step waiting for approval', () => {
    const steps = admissionViewExample(exampleRequestIds.arrived).steps
    const videos = steps.find((step) => step.key === 'journey_videos')
    const week = steps.find((step) => step.key === 'journey_week_checkin')
    const record = steps.find((step) => step.key === 'record')
    expect(videos && journeyDraft(videos)?.needsText).toBe(true)
    expect(week && journeyDraft(week)?.needsText).toBe(false)
    expect(record && journeyDraft(record)).toBeNull()
    expect(unfinished('Os vídeos: [cole aqui o link dos vídeos]')).toBe(true)
    expect(unfinished('Os vídeos: https://videos.example.com')).toBe(false)
  })

  it('approves a journey step with the edited text', async () => {
    const calls: { url: string; body: unknown }[] = []
    const fetcher = (async (url: string, init: RequestInit) => {
      calls.push({ url, body: JSON.parse(String(init.body)) })
      return new Response(JSON.stringify({ ok: true }), { status: 200 })
    }) as unknown as typeof fetch
    await approveJourneyStep('r-1', 'journey_videos', 'Oi! Os vídeos: https://videos.example.com', fetcher)
    expect(calls).toEqual([
      {
        url: '/api/admission/r-1/journey/journey_videos/approve',
        body: { text: 'Oi! Os vídeos: https://videos.example.com' },
      },
    ])
  })

  it('knows who is on the journey and keeps the old address working', () => {
    expect(onJourney({ ...fixtureSession, journey: true })).toBe(true)
    expect(onJourney({ ...fixtureSession, journey: false })).toBe(false)
    expect(onJourney({ ...fixtureSession, journey: undefined })).toBe(false)
    const onIt: Session = { ...fixtureSession, roles: ['employee'], journey: true }
    const after: Session = { ...onIt, journey: false }
    expect(renderSignedIn('/me/journey', onIt, [feature])).toContain('href="/me/journey"')
    expect(renderSignedIn('/me/journey', after, [feature])).not.toContain('href="/me/journey"')
    expect(feature.routes.some((route) => route.path === 'me/integration')).toBe(true)
  })

  it('keeps the links at hand after the journey ends', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <JourneyScreen
          journey={{ ...journeyExample(), messages: [], checkins: [] }}
          links={exampleOwnLinks()}
          onChanged={() => {}}
        />
      </MemoryRouter>,
    )
    expect(html).toContain('Sempre à mão')
    expect(html).toContain('Foto e assinatura de e-mail')
    expect(html).toContain('class="jo-only"')
    expect(html).not.toContain('<aside')
    expect(html).not.toContain('Qualidade de Vida no Trabalho')
    expect(html).not.toContain('Nada por aqui ainda')
  })

  it('tells who reads the check-in answers', () => {
    const html = renderJourney(journeyExample())
    expect(html).toContain('Sua liderança não vê as respostas')
    expect(html).toContain('role="radiogroup"')
  })
})

describe('e-mails before joining', () => {
  const arriving = () => dataOf(exampleRequestIds.arriving)
  const email = (key: string) => {
    const step = arriving().view.steps.find((candidate) => candidate.key === key)
    if (!step) throw new Error(`no ${key} in the example`)
    return step
  }
  const page = (step: StepView, runs = true) =>
    renderToStaticMarkup(
      <MemoryRouter>
        <EmailView data={arriving()} step={step} today="2026-01-05" onChanged={() => {}} runs={runs} />
      </MemoryRouter>,
    )

  it('lists each e-mail with its date and state, out of the steps of the plan', () => {
    const html = render(arriving(), '2026-01-05')
    expect(html).toContain('E-mails para Aurora')
    for (const state of [
      'Enviado',
      'Espera a sua leitura',
      'Falta completar o texto',
      'Agendado',
      'Sem texto ainda',
    ])
      expect(html).toContain(state)
    expect(html).toContain(`href="/admissions/${exampleRequestIds.arriving}/emails/first_day_email"`)
    expect(html).not.toContain('Escrever o e-mail')
    expect(html.match(/Como será o primeiro dia/g)).toHaveLength(1)
  })

  it('reads the state from the step', () => {
    const base = email('first_day_email')
    expect(emailState({ ...base, canDecide: false })).toBe('peopleTeam')
    expect(emailState({ ...base, approval: 'payroll', canDecide: false })).toBe('payroll')
    expect(emailState({ ...base, status: 'waiting', output: { draft: 'Oi', sentAt: null } })).toBe('failed')
    expect(emailState({ ...base, status: 'waiting', output: null })).toBe('later')
    expect(emailState({ ...base, status: 'done', output: { draft: 'Oi', sentAt: null } })).toBe('byHand')
  })

  it('says when the e-mail goes out and only offers the approval to who decides', () => {
    const step = { ...email('first_day_email'), dueDate: '2027-01-08' }
    const html = page(step)
    expect(html).toMatch(
      /Sai para Aurora em sexta-feira, 8 de jan( de 2027)?, às 9h, depois da sua aprovação\./,
    )
    expect(html).toContain('Assunto: Como será o seu primeiro dia')
    expect(html).toContain('De onde vem a agenda')
    expect(html).toContain('Aprovar o envio')
    const reader = page({ ...step, canDecide: false }, false)
    expect(reader).not.toContain('Aprovar o envio')
    expect(reader).not.toContain('Ajustar o texto')
  })

  it('opens the editor when a part is missing and lets the team adjust a scheduled e-mail', () => {
    expect(page(email('equipment_email'))).toContain('Troque o trecho entre colchetes antes de aprovar.')
    const scheduled = page({ ...email('work_email_email'), approval: null, canDecide: false })
    expect(scheduled).toContain('Ajustar o texto')
    expect(scheduled).not.toContain('Aprovar o envio')
    const proposal = page(email('proposal_email'))
    expect(proposal).not.toContain('Ajustar o texto')
    expect(proposal).toContain('Salário: o valor do cadastro')
    expect(proposal).not.toContain('{remuneracao}')
  })
})
