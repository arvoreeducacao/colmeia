import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { fixtureSession } from '../../session/fixture-session.js'
import type { Session } from '../../session/session.js'
import { admissionListExample, admissionViewExample } from '../admission/example-data.js'
import { exampleSurveys } from '../climate/climate-example.js'
import { exampleSignals } from '../climate/signals-example.js'
import { leadersExample } from '../leadership/example-data.js'
import { exampleReports } from '../listening/example-data.js'
import { examplePromotionIds, openPromotionsExample } from '../promotions/example-data.js'
import { createMockRecruitingClient } from '../recruiting/api/mock.js'
import { exampleList } from '../reviews/probation-example.js'
import { boardExample } from '../time/example-data.js'
import {
  DecideBox,
  DecideLoading,
  freshKeys,
  hasHero,
  lastHadHero,
  nextShown,
  rememberHero,
} from './decide-page.js'
import {
  admissionDecision,
  climateDecisions,
  climateReadingDecisions,
  countByArea,
  type Decision,
  decisionSources,
  exitEmailDecisions,
  joinDecisions,
  leadershipDecisions,
  listeningDecisions,
  liveRun,
  loadDecisions,
  openingDecisions,
  probationDecisions,
  promotionDecision,
  timeOffDecisions,
} from './decisions.js'
import { exampleWork } from './example-work.js'
import { present } from './view.js'
import { caringLine, workPath, workText, workTime } from './work-view.js'

const session = (roles: Session['roles']): Session => ({ ...fixtureSession, roles })
const peopleTeam = session(['people_team'])

function examples(): Decision[] {
  return [
    ...probationDecisions(exampleList('open', peopleTeam)),
    ...leadershipDecisions(leadersExample('month').leaders),
    ...climateDecisions(exampleSurveys(peopleTeam)),
    ...timeOffDecisions(boardExample.pending),
    ...listeningDecisions(exampleReports()),
  ]
}

const box = (decisions: Decision[], failed: Parameters<typeof DecideBox>[0]['result']['failed'] = []) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <DecideBox
        result={{ decisions, failed, caring: {}, work: null }}
        now={new Date('2026-12-18T15:00:00Z')}
      />
    </MemoryRouter>,
  )

describe('decisions', () => {
  it('keeps only what waits for a people-ops decision', () => {
    for (const decision of probationDecisions(exampleList('open', peopleTeam))) {
      expect(decision.area === 'probation' && decision.period.waitingDecision).toBe(true)
    }
    for (const decision of timeOffDecisions(boardExample.pending)) {
      expect(decision.area === 'time_off' && 'card' in decision && decision.card.canDecide).toBe(true)
    }
    for (const decision of climateDecisions(exampleSurveys(peopleTeam))) {
      expect(decision.area === 'climate' && 'survey' in decision && decision.survey.status).toBe('draft')
    }
    const toPayroll = timeOffDecisions(boardExample.pending, 3)[0]
    expect(toPayroll).toEqual({ area: 'time_off', id: 'time-off:payroll', toPayroll: 3 })
    expect(present(toPayroll as Decision)).toMatchObject({
      title: 'Mandar 3 pedidos aprovados à folha',
      to: '/time-off',
      action: 'Mandar à folha',
    })
    expect(timeOffDecisions([], 0)).toEqual([])
    expect(listeningDecisions([]).some((item) => 'conduct' in item)).toBe(false)
    expect(leadershipDecisions(leadersExample('month').leaders).some((item) => 'conduct' in item)).toBe(false)
  })

  it('asks Gente about each climate reading that proposes a message', () => {
    const groups = exampleSignals().reading?.groups ?? []
    const decisions = climateReadingDecisions(groups)
    expect(decisions).toHaveLength(1)
    const [decision] = decisions
    if (!decision) throw new Error('missing climate reading decision')
    expect(present(decision)).toMatchObject({
      title: 'O clima de Vendas piorou',
      to: '/climate',
      action: 'Ver e aprovar',
      facts: [{ text: 'A IA sugere mandar uma mensagem para Ícaro Nogueira', tone: 'ai' }],
    })
    expect(climateReadingDecisions(groups.map((group) => ({ ...group, status: 'approved' })))).toEqual([])
  })

  it('lists an opening once when it waits on the team', () => {
    const row = {
      id: '00000000-0000-4000-8000-000000000001',
      title: 'Pessoa analista',
      team: 'Dados',
      headcount: 1,
      badge: null,
      manager: { id: '00000000-0000-4000-8000-000000000002', name: 'Ana Teste' },
      peoplePartner: null,
      sourcing: 'inbound' as const,
      funnel: [{ stageId: 'a', name: 'Triagem', count: 1 }],
      goal: { target: 1, reached: 0, stageName: 'Oferta' },
      dueDate: null,
      now: { kind: 'waiting_on_you' as const, summary: 'Aprovar a vaga' },
      verdicts: [],
    }
    const decisions = openingDecisions([
      row,
      row,
      { ...row, id: '00000000-0000-4000-8000-000000000003', now: null },
    ])
    expect(decisions).toHaveLength(1)
    const view = present(decisions[0] as Decision)
    expect(view.to).toBe(`/openings/${row.id}`)
    expect(view.detail).toBe('Aprovar a vaga')
    const question = {
      ...row,
      now: {
        kind: 'waiting_on_you' as const,
        summary: '1 pergunta de candidato espera resposta',
        applicationId: '00000000-0000-4000-8000-000000000009',
      },
    }
    const asked = present(openingDecisions([question])[0] as Decision)
    expect(asked.to).toBe(`/openings/${row.id}/applications/00000000-0000-4000-8000-000000000009`)
    expect(asked.action).toBe('Responder na candidatura')

    const verdict = {
      id: '00000000-0000-4000-8000-000000000010',
      applicationId: '00000000-0000-4000-8000-000000000011',
      name: 'Rita Exemplo',
      stage: 'Dinâmica',
      next: 'Conversa com líder',
      nextLeader: 'Ana Teste',
      suggestion: 'advance' as const,
      reason: 'mostrou os requisitos da vaga.',
      at: '2026-12-18T13:00:00.000Z',
      startsAt: '2026-12-18T12:00:00.000Z',
      durationSeconds: 2520,
      met: 4,
      total: 5,
    }
    const read = openingDecisions([{ ...row, now: null, verdicts: [verdict] }])
    expect(read).toHaveLength(1)
    const readView = present(read[0] as Decision)
    expect(readView.title).toBe('Passar Rita Exemplo para a conversa com Ana Teste?')
    expect(readView.to).toBe(`/openings/${row.id}/applications/${verdict.applicationId}`)
    expect(readView.action).toBe('Decidir a etapa')
    expect(readView.facts.map((fact) => fact.text)).toEqual([
      'A IA sugere seguir',
      '4 de 5 requisitos',
      'Dinâmica · 18 de dezembro · 42 min',
    ])
    const insider = openingDecisions([
      {
        ...row,
        now: null,
        verdicts: [{ ...verdict, stage: 'Triagem', next: 'WhatsApp', nextLeader: null, insider: true }],
      },
    ])
    const insiderView = present(insider[0] as Decision)
    expect(insiderView.title).toBe('Passar Rita Exemplo para WhatsApp?')
    expect(insiderView.facts.map((fact) => fact.text)).toContain('Da casa')
  })

  it('asks for the admission step the person can act on', () => {
    const { requests } = admissionListExample()
    const found = requests.flatMap((request) => {
      const decision = admissionDecision(request, admissionViewExample(request.id).steps)
      return decision ? [decision] : []
    })
    for (const decision of found) {
      const view = present(decision)
      expect(view.to).toMatch(/^\/admissions\//)
      expect(view.title.length).toBeGreaterThan(0)
    }
  })

  it('sends an offboarding decision to the offboarding screen with the last day', () => {
    const [first] = admissionListExample().requests
    if (!first) throw new Error('no admission in the example')
    const leaving = {
      ...first,
      kind: 'offboarding',
      anchorDate: '2027-01-16',
      status: 'awaiting_plan_approval',
    } as const
    const decision = admissionDecision(leaving, null)
    if (!decision) throw new Error('missing offboarding decision')
    const view = present(decision)
    expect(view.to).toBe(`/offboardings/${first.id}`)
    expect(view.facts.map((fact) => fact.text)).toContain('Último dia 16 de janeiro')
    const [item] = exampleWork(new Date('2026-12-16T20:00:00.000Z')).items
    if (!item) throw new Error('example work is empty')
    expect(workPath({ ...item, agent: 'offboarding', subjectRef: 'flow_request:abc' })).toBe(
      '/offboardings/abc',
    )
  })

  it('sends a position change to its own page and leaves the leader step to the leader', () => {
    const decide = (id: string, payroll = false) => {
      const request = openPromotionsExample().requests.find((item) => item.id === id)
      if (!request) throw new Error('no position change in the example')
      return promotionDecision(request, request.steps, { canDecidePlan: true, payroll })
    }
    const proposal = decide(examplePromotionIds.proposal)
    if (!proposal) throw new Error('missing promotion decision')
    expect(present(proposal).to).toBe(`/promotions/${examplePromotionIds.proposal}`)
    expect(box([proposal])).toContain('Diego Farias')
    expect(decide(examplePromotionIds.asked)).toMatchObject({ area: 'promotions', step: null })
    expect(decide(examplePromotionIds.leadership)).toBeNull()
    expect(decide(examplePromotionIds.told)).toBeNull()
    expect(decide(examplePromotionIds.pay)).toBeNull()
    expect(decide(examplePromotionIds.pay, true)).toMatchObject({ step: { key: 'pay' } })
  })

  it('shows each late e-mail of an exit on its own row, even behind another step', () => {
    const [first] = admissionListExample().requests
    const [base] = admissionViewExample().steps
    if (!first || !base) throw new Error('no admission in the example')
    const leaving = { ...first, kind: 'offboarding', status: 'running', anchorDate: '2026-12-10' } as const
    const step = (key: string, patch: Partial<typeof base>, action: string | null = null) => ({
      ...base,
      status: 'awaiting_approval' as const,
      canDecide: true,
      canAct: false,
      ...patch,
      key,
      definition: { ...base.definition, key, name: key, action },
    })
    const draft = { draft: 'Oi!', approvedAt: null, sentAt: null }
    const steps = [
      step('documents', { status: 'waiting', canAct: true, canDecide: false, dueDate: '2026-12-30' }),
      step('severance_email', { output: draft, dueDate: '2026-12-07' }, 'draft_email'),
      step(
        'questions_email',
        { status: 'waiting', canDecide: false, output: draft, dueDate: '2026-12-10' },
        'draft_email',
      ),
    ]
    expect(admissionDecision(leaving, steps)).toMatchObject({ step: { key: 'documents' } })
    const emails = exitEmailDecisions(leaving, steps, true)
    expect(emails.map((decision) => present(decision).to)).toEqual([
      `/offboardings/${first.id}/emails/severance_email`,
      `/offboardings/${first.id}/emails/questions_email`,
    ])
    const html = box(emails)
    expect(html).toContain('Prazo era 7 de dezembro')
    expect(html).toContain('Prazo era 10 de dezembro')
    expect(exitEmailDecisions(leaving, steps, false)).toHaveLength(1)
    expect(exitEmailDecisions({ ...leaving, kind: 'admission' }, steps, true)).toEqual([])
  })

  it('leaves a plan approval out for someone who cannot approve the plan', () => {
    const [first] = admissionListExample().requests
    if (!first) throw new Error('no admission in the example')
    const proposed = { ...first, status: 'awaiting_plan_approval' } as const
    expect(admissionDecision(proposed, null)).toMatchObject({ step: null })
    expect(admissionDecision(proposed, null, false)).toBeNull()
  })

  it('counts by area', () => {
    const decisions = examples()
    const counts = countByArea(decisions)
    expect(Object.values(counts).reduce((sum, count) => sum + count, 0)).toBe(decisions.length)
  })

  it('loads only the areas the session can see and reports the ones that fail', async () => {
    const recruiting = createMockRecruitingClient({ thinkingMs: 0 })
    const payroll = session(['payroll'])
    const visible = decisionSources(payroll, recruiting)
      .filter((source) => source.visible(payroll))
      .map((source) => source.area)
    expect(visible).toEqual(['openings', 'enter_and_leave', 'time_off'])
    const failing = { ...recruiting, listOpenings: () => Promise.reject(new Error('down')) }
    const result = await loadDecisions(session([]), failing, new AbortController().signal)
    expect(result.failed).toEqual(['openings'])
  })

  it('shares one load between the menu badge and the page', async () => {
    const recruiting = createMockRecruitingClient({ thinkingMs: 0 })
    let calls = 0
    const counting = {
      ...recruiting,
      listOpenings: (...args: Parameters<typeof recruiting.listOpenings>) => {
        calls += 1
        return recruiting.listOpenings(...args)
      },
    }
    const viewer = session([])
    const badge = joinDecisions(viewer, counting)
    const page = joinDecisions(viewer, counting)
    expect(page).toBe(badge)
    await badge
    expect(calls).toBe(2)
    await joinDecisions(viewer, counting)
    expect(calls).toBe(4)
  })
})

describe('DecideBox', () => {
  it('shows the empty state that fills the area when nothing waits', () => {
    const html = box([])
    expect(html).toContain('Nada para decidir hoje')
    expect(html).toContain('dc-empty-area')
    expect(html).not.toContain('dc-hero')
  })

  it('leads with one hero that carries the only primary and gives every other row a tertiary action', () => {
    const decisions = examples()
    expect(decisions.length).toBeGreaterThan(2)
    const html = box(decisions)
    expect(html.match(/e-btn-primary/g)).toHaveLength(1)
    expect(html.match(/class="dc-hero"/g)).toHaveLength(1)
    expect(html.match(/e-btn-tertiary/g)).toHaveLength(decisions.length - 1)
    expect(html).not.toContain('e-btn-default')
    expect(html).toContain(`, ${decisions.length} no total.`)
    expect(html).toContain('Sexta, 18 de dezembro')
    for (const decision of decisions) expect(html).toContain(present(decision).action)
  })

  it('says which areas could not load in an error block with a retry, never in loose red text', () => {
    const html = box([], ['time_off', 'listening'])
    expect(html).toContain('Não deu para carregar férias e escuta')
    expect(html).toContain('class="e-empty e-error is-compact"')
    expect(html).toContain('Tentar de novo</button>')
    expect(html).not.toContain('dc-failed')
  })
})

describe('nextShown', () => {
  it('marks what arrived as fresh and keeps what left in place while it leaves', () => {
    const [first, second, third] = examples()
    if (!first || !second || !third) throw new Error('examples are short')
    const start = nextShown(null, [first, second])
    expect(start.map((item) => item.state)).toEqual(['still', 'still'])
    const next = nextShown(start, [second, third])
    expect(next.map((item) => [item.decision.id, item.state])).toEqual([
      [first.id, 'leaving'],
      [second.id, 'still'],
      [third.id, 'fresh'],
    ])
  })
})

describe('AI work', () => {
  it('says what the AI is caring for in one line', () => {
    expect(caringLine({})).toBeNull()
    expect(caringLine({ openings: 6, enter_and_leave: 3, probation: 4, climate: 1 })).toEqual({
      total: '14 coisas',
      parts: '6 vagas, 3 admissões, 4 experiências e 1 pesquisa de clima',
    })
  })

  it('writes each action, links its subject and shows the hour or yesterday', () => {
    const now = new Date('2026-12-16T20:00:00.000Z')
    const [reply, screening] = exampleWork(now).items
    if (!reply || !screening) throw new Error('example work is short')
    expect(workText(reply)).toBe('Leu 9 respostas de pesquisa.')
    expect(workPath(reply)).toBe('/climate/surveys/example')
    expect(workPath(screening)).toBe('/openings')
    expect(workText({ ...screening, action: 'unknown_action', count: 2 })).toBe(
      'Trabalhou 2 vezes nas vagas.',
    )
    expect(workTime('2026-12-16T19:00:00.000Z', now)).toBe('16:00')
    expect(workTime('2026-12-15T19:00:00.000Z', now)).toBe('ontem')
  })

  it('shows the caring line and the done list in the box', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <DecideBox
          result={{ decisions: [], failed: [], caring: { openings: 2 }, work: exampleWork(new Date()) }}
        />
      </MemoryRouter>,
    )
    expect(html).toContain('2 coisas')
    expect(html).toContain('Feito desde ontem')
    expect(html).toContain('Fez a triagem de 14 candidaturas.')
  })

  it('shows at most five done rows and a link to the rest', () => {
    const now = new Date()
    const base = exampleWork(now).items[0]
    const items = Array.from({ length: 7 }, (_, index) => ({ ...base, action: `action_${index}` }))
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <DecideBox
          result={{ decisions: [], failed: [], caring: {}, work: { since: now.toISOString(), items } }}
        />
      </MemoryRouter>,
    )
    expect(html.match(/class="dc-done-row/g)).toHaveLength(5)
    expect(html).toContain('>Mostrar mais 2<')
    expect(html).not.toContain('Ver todas')
  })

  it('marks as fresh only rows that are new or moved since the last load', () => {
    const items = exampleWork(new Date()).items
    const [first, ...rest] = items
    if (!first) throw new Error('example work is empty')
    const previous = new Map(rest.map((item) => [`${item.agent}-${item.action}`, item.lastAt]))
    expect(freshKeys(null, items).size).toBe(0)
    expect([...freshKeys(previous, items)]).toEqual([`${first.agent}-${first.action}`])
  })
})

describe('deadline', () => {
  it('says when the deadline was on an overdue item, so the hero explains why it leads', () => {
    const [first] = timeOffDecisions(boardExample.pending)
    if (first?.area !== 'time_off' || !('card' in first)) throw new Error('time off example is empty')
    const late: Decision = { ...first, card: { ...first.card, startDate: '2026-12-10' } }
    expect(box([late])).toContain('Prazo era 10 de dezembro')
  })
})

describe('A IA agora', () => {
  it('shows the steps of a running agent step as done, current and next', () => {
    const view = admissionViewExample()
    const steps = view.steps.map((step, index) => ({
      ...step,
      owner: index === 2 ? ('agent' as const) : step.owner,
      status: index < 2 ? ('done' as const) : index === 2 ? ('running' as const) : ('pending' as const),
    }))
    const request = { ...view.request, status: 'running' as const, steps, canDecidePlan: true }
    const run = liveRun(request)
    expect(run?.steps.slice(0, 4).map((step) => step.state)).toEqual(['done', 'done', 'current', 'next'])
    expect(
      liveRun({ ...request, steps: steps.map((step) => ({ ...step, status: 'pending' as const })) }),
    ).toBeNull()
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <DecideBox
          result={{ decisions: [], failed: [], caring: {}, work: null, live: run ? [run, run] : [] }}
        />
      </MemoryRouter>,
    )
    expect(html).toContain('dc-live-step is-current')
    expect(html).toContain('Mais 1 em andamento')
  })
})

describe('the highlight place while loading', () => {
  it('keeps the place of the highlight unless the last visit had none', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <DecideLoading hero />
      </MemoryRouter>,
    )
    expect(html).toContain('dc-hero dc-hero-bones')
    const none = renderToStaticMarkup(
      <MemoryRouter>
        <DecideLoading hero={false} />
      </MemoryRouter>,
    )
    expect(none).not.toContain('dc-hero-bones')
  })

  it('remembers only whether there was a highlight', () => {
    const store = new Map<string, string>()
    const storage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key),
    }
    const previous = globalThis.localStorage
    Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true })
    try {
      expect(lastHadHero()).toBe(true)
      rememberHero(false)
      expect([...store.values()]).toEqual(['none'])
      expect(lastHadHero()).toBe(false)
      rememberHero(true)
      expect(store.size).toBe(0)
    } finally {
      Object.defineProperty(globalThis, 'localStorage', { value: previous, configurable: true })
    }
  })
})

describe('the highlight remembered for the next visit', () => {
  const today = '2026-12-20'
  it('comes from the whole list, whatever area filter was on when the person left', () => {
    const timeOff = timeOffDecisions(boardExample.pending)
    const probation = probationDecisions(exampleList('open', peopleTeam))
    expect(hasHero([...timeOff, ...probation], today)).toBe(true)
    expect(hasHero(timeOff, today)).toBe(true)
    expect(hasHero([], today)).toBe(false)
  })
})
