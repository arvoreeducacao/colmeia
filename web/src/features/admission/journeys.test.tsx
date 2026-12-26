import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { fixtureSession } from '../../session/fixture-session.js'
import { SessionProvider } from '../../session/session-context.js'
import { AdmissionView } from './admission-page.js'
import { boardSummary, inTab, JourneyBoardView } from './admissions-page.js'
import { admissionViewExample, exampleRequestIds, journeyExample, recordExample } from './example-data.js'
import { JourneyScreen } from './journey-page.js'
import { followUps, nextStep } from './journey-tabs.js'
import type { JourneyConversation, OwnJourney } from './journeys-api.js'
import { boardExample, ownJourneyExample, personJourneyExample } from './journeys-example.js'
import {
  conversationState,
  emailMoment,
  firstEmail,
  ownGroups,
  ownSummary,
  ownTitle,
  phaseDates,
  rowMark,
} from './journeys-view.js'

const today = () => new Date().toISOString().slice(0, 10)
const directory = { people: [], teams: [], positions: [] }

const board = (props: Partial<Parameters<typeof JourneyBoardView>[0]> = {}) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <JourneyBoardView rows={boardExample().journeys} today={today()} {...props} />
    </MemoryRouter>,
  )

const page = (requestId: string, phase?: string, followsOnly = false, readsTime = false) =>
  renderToStaticMarkup(
    <MemoryRouter initialEntries={[phase ? `/?phase=${phase}` : '/']}>
      <SessionProvider session={fixtureSession}>
        <AdmissionView
          data={{
            view: admissionViewExample(requestId),
            record: followsOnly ? null : recordExample(requestId),
            documents: null,
            directory,
            journey: followsOnly
              ? { phase: 'first_days', contents: null, probation: null }
              : personJourneyExample(requestId),
          }}
          today={today()}
          onChanged={() => {}}
          followsOnly={followsOnly}
          readsTime={readsTime}
        />
      </SessionProvider>
    </MemoryRouter>,
  )

const conversation = (extra: Partial<JourneyConversation> = {}): JourneyConversation => ({
  day: 45,
  dueOn: '2027-02-17',
  status: 'scheduled',
  held: false,
  personAnswered: false,
  leaderAnswered: false,
  ...extra,
})

beforeAll(() => {
  vi.useFakeTimers({ now: new Date('2026-12-23T15:00:00Z'), toFake: ['Date'] })
})

afterAll(() => {
  vi.useRealTimers()
})

describe('admissions by phase', () => {
  it('groups the people by phase and opens with the e-mail to read', () => {
    const html = board()
    const order = [
      'Ler o e-mail',
      'Antes de entrar',
      'Benício Prado',
      'Primeiros dias',
      'Caio Prado',
      'Téo Lins',
    ]
    const places = order.map((label) => html.indexOf(label))
    expect(places.every((place) => place > 0)).toBe(true)
    expect([...places].sort((a, b) => a - b)).toEqual(places)
    expect(html).toContain('2 de 6 conteúdos vistos')
    expect(html).not.toContain('Ana Reis')
    expect(boardSummary(boardExample().journeys)).toBe(
      '4 pessoas na jornada. Um e-mail espera a sua leitura.',
    )
  })

  it('keeps the closed admissions one tab away and finds a person by name', () => {
    expect(board({ initialTab: 'closed' })).toContain('Ana Reis')
    const found = board({ initialQuery: 'caio' })
    expect(found).toContain('Caio Prado')
    expect(found).not.toContain('Téo Lins')
    expect(board({ initialQuery: 'ninguem' })).toContain('Ninguém com esse nome.')
  })

  it('opens on what waits for the DP when the DP reads the list', () => {
    const html = board({ payroll: true })
    expect(html).toContain('Do DP')
    expect(html).toContain('Aurora Lins')
    expect(html).not.toContain('Caio Prado')
    expect(boardExample().journeys.filter((row) => inTab(row, 'journey'))).toHaveLength(4)
  })

  it('shows what asks for action first in each row', () => {
    const row = boardExample().journeys.find((item) => item.id === exampleRequestIds.arrived)
    if (!row) throw new Error('missing row')
    const mark = (extra: object) => rowMark({ ...row, ...extra })
    expect(mark({}).label).toMatch(/^Conversa de 45 dias em /)
    expect(mark({ conversations: [conversation({ status: 'ready' })] })).toEqual({
      status: 'warn',
      label: 'Decisão de 45 dias esperando',
    })
    expect(mark({ conversations: [conversation({ status: 'decided' })] }).label).toBe(
      'Conversa de 45 dias feita',
    )
    expect(mark({ decisions: 2 }).label).toBe('2 aprovações esperam você')
    expect(mark({ status: 'failed', decisions: 2 }).status).toBe('risk')
    expect(mark({ phase: 'first_days', contents: null }).label).toBe('Sem trilha de integração')
  })

  it('says when the e-mail goes out, and when the date already passed', () => {
    const email = firstEmail(boardExample().journeys)
    expect(email?.requestId).toBe(exampleRequestIds.arriving)
    const on = (dueDate: string | null, scheduled: boolean) =>
      emailMoment({ dueDate, scheduled }, '2027-01-07')
    expect(on('2027-01-08', true)).toBe('Sai em 8 de janeiro, às 9h')
    expect(on('2027-01-08', false)).toBe('Para mandar até 8 de janeiro')
    expect(on('2027-01-05', true)).toBe('Era para sair em 5 de janeiro')
    expect(on(null, true)).toBe('Sem data')
  })
})

describe('the journey of one person', () => {
  it('dates each phase from the first day', () => {
    expect(phaseDates('2027-01-04')).toEqual({
      before: 'até 3 de janeiro',
      first_days: '4 a 8 de janeiro',
      ninety_days: 'até 3 de abril',
    })
    expect(phaseDates('2027-01-28').first_days).toBe('28 de janeiro a 3 de fevereiro')
    expect(phaseDates(null).before).toBe('sem data de início')
  })

  it('opens on the phase of today and tells which phase has something waiting', () => {
    const html = page(exampleRequestIds.arriving)
    expect(html).toContain('E-mails para Aurora')
    expect(html).toMatch(/aria-current="page"[^>]*><b>Antes de entrar/)
    expect(html).toContain('esperam você')
  })

  it('splits what the person saw from what is left', () => {
    const html = page(exampleRequestIds.firstDays, 'first_days')
    expect(html).toContain('Já viu')
    expect(html).toContain('Falta')
    expect(html).toContain('href="/tracks/onboarding/preview/lessons/who"')
    expect(html).toContain('Ainda não concluiu')
  })

  it('leads to the time and the reminder only for the people team', () => {
    const html = page(exampleRequestIds.firstDays, 'first_days', false, true)
    expect(html).toContain('Ver o tempo em cada um')
    expect(html).toContain('Lembrar agora')
    const plain = page(exampleRequestIds.firstDays, 'first_days')
    expect(plain).not.toContain('Ver o tempo em cada um')
    expect(plain).not.toContain('Lembrar agora')
  })

  it('follows the check-ins and the conversations up to day 90', () => {
    const html = page(exampleRequestIds.arrived, 'ninety_days')
    expect(html).toContain('Acompanhamento')
    expect(html).toContain('Conversa e decisão dos 90 dias')
    expect(html).toContain('Próximo passo')
    const rows = followUps(admissionViewExample(exampleRequestIds.arrived).steps, [conversation()], {
      name: 'Téo',
      href: null,
    })
    expect(rows.map((row) => row.day)).toEqual([5, 30, 45])
  })

  it('shows no contents, reading or link to the record to who only follows', () => {
    const html = page(exampleRequestIds.firstDays, 'first_days', true)
    expect(html).not.toContain('Já viu')
    expect(html).not.toContain('Ver a ficha')
    expect(html).not.toContain('Os conteúdos aparecem aqui')
    expect(page(exampleRequestIds.arrived, 'ninety_days', true)).not.toContain('Leitura até aqui')
  })

  it('tells who still has to answer the conversation and what comes next', () => {
    const asking = (extra: Partial<JourneyConversation>) =>
      conversationState(conversation({ status: 'asking', ...extra }), 'Téo').label
    expect(asking({})).toBe('Esperando as duas respostas')
    expect(asking({ personAnswered: true })).toBe('Falta a resposta da liderança')
    expect(asking({ leaderAnswered: true })).toBe('Falta a resposta de Téo')
    expect(asking({ held: true })).toBe('Parada, falta aprovar as perguntas')
    expect(nextStep([conversation({ held: true })], 'Téo')).toContain('Ela só sai no Slack depois')
    expect(nextStep([conversation()], 'Téo')).toContain('Conversa de 45 dias até 17 de fevereiro')
    expect(nextStep([conversation({ status: 'ready' })], 'Téo')).toContain('espera a decisão')
    expect(nextStep([], 'Téo')).toBe('Nada marcado daqui para a frente.')
  })
})

describe('my journey', () => {
  const own = (extra: Partial<OwnJourney> = {}): OwnJourney => ({
    ...ownJourneyExample(),
    startDate: '2027-01-04',
    phase: 'first_days',
    ...extra,
  })

  it('greets the person by the day they are in', () => {
    expect(ownTitle(own(), '2027-01-06')).toBe('Oi, Aurora. Este é o seu terceiro dia')
    expect(ownTitle(own({ phase: 'ninety_days' }), '2027-02-25')).toBe('Oi, Aurora. Dia 53 dos seus 90')
    expect(ownTitle(own({ phase: 'before' }), '2027-01-02')).toContain('Falta pouco')
    expect(ownTitle(own({ phase: null }), '2027-06-01')).toBe('Minha jornada')
    expect(ownSummary(own())).toMatch(/^Você já viu 2 de 6 conteúdos\./)
  })

  it('separates today, this week and the 90 days', () => {
    const [seen, , next, open, week, later] = own().contents
    if (!seen || !next || !open || !week || !later) throw new Error('missing contents')
    const groups = ownGroups(
      own({
        contents: [
          { ...seen, completedOn: '2027-01-04' },
          { ...seen, lessonId: 'today', completedOn: '2027-01-06' },
          next,
          open,
          { ...week, state: 'locked', opensOn: '2027-01-08' },
          { ...later, state: 'locked', opensOn: '2027-01-13' },
        ],
      }),
      '2027-01-06',
    )
    const ids = (contents: { lessonId: string }[]) => contents.map((content) => content.lessonId)
    expect(groups.next?.lessonId).toBe('who')
    expect(ids(groups.now)).toEqual(['today', 'requests'])
    expect(ids(groups.week)).toEqual(['areas'])
    expect(ids(groups.later)).toEqual(['security'])
    expect(ids(groups.done)).toEqual(['welcome'])
  })

  it('opens the lesson on the side of the person and never one that is still closed', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <JourneyScreen
          journey={{ ...journeyExample(), checkins: [], messages: [] }}
          own={ownJourneyExample()}
          onChanged={() => {}}
        />
      </MemoryRouter>,
    )
    expect(html).toContain('href="/me/tracks/onboarding/lessons/who"')
    expect(html).not.toContain('lessons/security"')
    expect(html).toContain('Conversa de 45 dias')
    expect(html).toContain('A sua agenda')
  })
})
