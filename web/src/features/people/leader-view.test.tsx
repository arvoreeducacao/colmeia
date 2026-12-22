import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Role } from '../../../../src/core/types.js'
import { examplePeopleIds } from '../../../../src/org/fixtures.js'
import { exampleProfileData } from '../../../../src/profile/fixtures.js'
import { loadProfile } from '../../../../src/profile/profile.js'
import { inMemoryProfileSource } from '../../../../src/profile/source.js'
import { ApiError } from '../../api/fetch-json.js'
import type { Session } from '../../session/session.js'
import { SessionProvider } from '../../session/session-context.js'
import { personMonthExample as monthExample } from '../time/clock-examples.js'
import { examplePersonTimeOff } from './example-data.js'
import { dateRange } from './format.js'
import { loadHistory, loadPersonMonth, loadPersonTimeOff } from './leader-load.js'
import {
  AbsenceParts,
  CareerParts,
  HistoryContent,
  HoursContent,
  Part,
  TimeOffContent,
} from './leader-view.js'
import { PersonContent, type PersonTab } from './person-page.js'

const today = '2026-12-15'
const id = (key: string) => examplePeopleIds[key] as string

const sessionOf = (key: string, roles: Role[] = ['employee']): Session => {
  const person = exampleProfileData.people.find((candidate) => candidate.id === id(key))
  if (!person) throw new Error('missing example person')
  return { person, roles }
}

const inRouter = (node: React.ReactNode) => renderToStaticMarkup(<MemoryRouter>{node}</MemoryRouter>)

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('leader parts on the person page', () => {
  it('opens the four parts with their own skeleton while each one loads', async () => {
    const marta = sessionOf('marta')
    const profile = await loadProfile({
      source: inMemoryProfileSource(exampleProfileData),
      viewer: { personId: marta.person.id, roles: marta.roles },
      personId: id('joana'),
      today,
    })
    if (!profile) throw new Error('missing profile')
    const parts = { personId: id('joana'), session: marta, relation: profile.relation }
    const page = (tab: PersonTab) =>
      inRouter(
        <SessionProvider session={marta}>
          <PersonContent
            profile={profile}
            today={today}
            tab={tab}
            panels={{ absences: <AbsenceParts {...parts} />, career: <CareerParts {...parts} /> }}
          />
        </SessionProvider>,
      )
    const summary = page('summary')
    expect(summary).toContain('Férias e folgas')
    expect(summary).toContain('Banco de horas')
    expect(summary.match(/class="sk sk-list-wrap"/g)).toHaveLength(1)
    expect(summary).toContain('sk sk-stat-wrap')
    const journey = page('journey')
    expect(journey).toContain('Cargos e times')
    expect(journey).toContain('Avaliações')
    expect(journey.match(/class="sk sk-list-wrap"/g)).toHaveLength(2)
    expect(journey).toContain('1:1 com a Marta, com resultado e combinado')
    expect(journey).not.toContain('Contratação aceita para Assistente de DP')
    for (const html of [summary, journey]) {
      expect(html).not.toContain('Remuneração')
      expect(html).not.toContain('Salário ajustado')
    }
  })

  it('keeps the reviews from payroll, who has no access to them', () => {
    const joana = sessionOf('joana', ['employee', 'payroll'])
    const html = inRouter(<CareerParts personId={id('lara')} session={joana} relation="other" />)
    expect(html).toContain('Cargos e times')
    expect(html).not.toContain('Avaliações')
  })
})

describe('time off part', () => {
  it('lists pending and approved time off, the vacation balance and where to decide', () => {
    const html = inRouter(<TimeOffContent data={examplePersonTimeOff} />)
    expect(html).toContain('<span class="pp-when e-num">11 a 22 de janeiro de 2027</span>')
    expect(html).toContain('Férias, 12 dias<span class="e-chip e-chip-line">esperando aprovação</span>')
    expect(html).toContain('Folga, 1 dia<span class="e-chip">aprovado</span>')
    expect(html).toContain('15 dias até 1 de maio de 2027')
    expect(html).toContain('href="/me/time-off"')
    expect(inRouter(<TimeOffContent data={examplePersonTimeOff} decides={false} />)).not.toContain(
      'href="/me/time-off"',
    )
  })

  it('marks an estimated balance and drops the deadline of a contractor', () => {
    const [period] = examplePersonTimeOff.periods
    const estimated = inRouter(
      <TimeOffContent data={{ ...examplePersonTimeOff, periods: [{ ...period, estimated: true }] }} />,
    )
    expect(estimated).toContain(
      '15 dias até 1 de maio de 2027<span class="e-chip e-chip-line">estimado</span>',
    )
    const contractor = inRouter(
      <TimeOffContent
        data={{ ...examplePersonTimeOff, periods: [{ ...period, deadline: null, estimated: true }] }}
      />,
    )
    expect(contractor).toContain('15 dias do período até 01/05/2026')
    expect(contractor).not.toContain('até 1 de maio')
    expect(contractor).not.toContain('pagas em dobro')
  })

  it('says when there is no time off and no balance, without the decide link', () => {
    const html = inRouter(<TimeOffContent data={{ personId: 'x', requests: [], periods: [] }} />)
    expect(html).toContain('Sem férias nem folgas nos últimos 12 meses.')
    expect(html).toContain('Sem saldo de férias a vencer.')
    expect(html).not.toContain('href="/me/time-off"')
  })
})

describe('hour balance part', () => {
  it('shows the month balance, the days with a missing punch and the way to the mirror', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <HoursContent data={{ ...monthExample, balance: true }} />
      </MemoryRouter>,
    )
    expect(html).toContain('<b class="pp-stat-value e-num">−5 h 48</b>')
    expect(html).toContain('saldo de dezembro de 2026')
    expect(html).toContain('2 dias com batida faltando')
    expect(html).toContain('href="/time-clock/people/person-1?month=2026-12"')
  })

  it('shows only the worked hours while the balance comes from the external time clock', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <HoursContent data={monthExample} />
      </MemoryRouter>,
    )
    expect(html).toContain('<b class="pp-stat-value e-num">98 h 12</b>')
    expect(html).toContain('trabalhadas em dezembro de 2026')
    expect(html).not.toContain('saldo de')
  })

  it('says the person does not punch instead of a balance', () => {
    const html = renderToStaticMarkup(<HoursContent data={{ ...monthExample, required: false, days: [] }} />)
    expect(html).toContain('Esta pessoa não bate ponto.')
    expect(html).not.toContain('pp-stat-value')
  })

  it('says when the month has no punch yet', () => {
    const html = renderToStaticMarkup(<HoursContent data={{ ...monthExample, days: [] }} />)
    expect(html).toBe('<p class="pp-note">Nenhuma batida registrada neste mês.</p>')
  })

  it('shows who sees the hour balance when the policy refuses it, and no value', () => {
    const html = renderToStaticMarkup(
      <Part
        id="hours"
        copy={{
          title: 'Banco de horas',
          loading: 'Carregando',
          forbidden: 'Só a pessoa vê.',
          error: { title: 'x', text: 'y', retry: 'z' },
        }}
        resource={{ status: 'error', error: new ApiError(403, '/api/time/people/x/month') }}
        help={<span>ajuda do número</span>}
        shape="stat"
      >
        {() => <b>valor</b>}
      </Part>,
    )
    expect(html).not.toContain('ajuda do número')
    expect(html).toContain('<p class="pp-note pp-locked">')
    expect(html).toContain('Só a pessoa vê.')
    expect(html).not.toContain('valor')
    expect(html).not.toContain('sk-stat')
  })
})

describe('history parts', () => {
  it('lists events with their date, or says that nothing was registered', () => {
    const events = exampleProfileData.events.filter((event) => event.type === 'review_signed')
    expect(renderToStaticMarkup(<HistoryContent events={events} empty="Nada." />)).toContain(
      'Avaliação do ciclo 2025 assinada',
    )
    expect(renderToStaticMarkup(<HistoryContent events={[]} empty="Nada." />)).toBe(
      '<p class="pp-note">Nada.</p>',
    )
  })
})

describe('example data in development', () => {
  const offline = () =>
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('', { status: 502 })),
    )
  const signal = new AbortController().signal

  it('keeps the hour balance from a leader and gives it to the people team', async () => {
    offline()
    const joana = id('joana')
    await expect(loadPersonMonth(joana, sessionOf('marta'))(signal)).rejects.toMatchObject({ status: 403 })
    await expect(
      loadPersonMonth(joana, sessionOf('marta', ['employee', 'people_team']))(signal),
    ).resolves.toMatchObject({ personId: joana, month: '2026-12' })
  })

  it('gives the leader the time off and the reviews, and refuses a colleague', async () => {
    offline()
    const joana = id('joana')
    await expect(loadPersonTimeOff(joana, sessionOf('marta'))(signal)).resolves.toMatchObject({
      personId: joana,
    })
    await expect(loadPersonTimeOff(joana, sessionOf('caetano'))(signal)).rejects.toMatchObject({
      status: 403,
    })
    const reviews = await loadHistory(joana, 'reviews', sessionOf('marta'))(signal)
    expect(reviews.events.map((event) => event.summary)).toEqual(['Avaliação do ciclo 2025 assinada'])
    await expect(loadHistory(joana, 'reviews', sessionOf('caetano'))(signal)).rejects.toMatchObject({
      status: 403,
    })
  })
})

describe('date range', () => {
  it('writes one day, a range in one month and a range across months', () => {
    expect(dateRange('2026-11-20', '2026-11-20')).toBe('20 de novembro de 2026')
    expect(dateRange('2026-07-06', '2026-07-20')).toBe('6 a 20 de julho de 2026')
    expect(dateRange('2026-12-28', '2027-01-08')).toBe('28 de dez a 8 de janeiro de 2027')
  })
})
