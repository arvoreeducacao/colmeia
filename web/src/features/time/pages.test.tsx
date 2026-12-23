import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { buildOrgChart } from '../../../../src/org/chart.js'
import { exampleOrg } from '../../../../src/org/fixtures.js'
import { renderSignedIn } from '../../app/test-render.js'
import { fixtureSession } from '../../session/fixture-session.js'
import type { Session } from '../../session/session.js'
import { boardExample, emptyBoardExample, mineExample } from './example-data.js'
import { feature } from './feature.js'
import { hasEstimatedDays, MyRequests, MyTeam, teamStatus, timeOffOutsideTeam } from './my-time-off-page.js'
import { boardQuery, canExport, canSeeCompanyBoard, teamOptions } from './people-time-off-page.js'
import { TimeOffForm } from './time-off-form.js'

const employee: Session = { ...fixtureSession, roles: ['employee'] }
const peopleTeam: Session = { ...fixtureSession, roles: ['employee', 'people_team'] }

describe('time pages', () => {
  it('registers the time clock and time off pages in the Eu menu', () => {
    const html = renderSignedIn('/me/time-clock', employee, [feature])
    expect(html).toContain('<h1 class="e-visually-hidden">Ponto</h1>')
    expect(html).toContain('href="/me/time-clock/month"')
    expect(html).toContain('href="/me/time-off"')
    expect(html).not.toContain('href="/time-off"')
    expect(html).toContain('Carregando')
    expect(html).not.toContain('planta')
  })

  it('shows the company calendar in the Gente e DP menu', () => {
    const html = renderSignedIn('/time-off', peopleTeam, [feature])
    expect(html).toContain('<h1 class="e-visually-hidden">Férias e ausências</h1>')
    expect(html).toContain('href="/time-off"')
  })

  it('keeps the company calendar to the people team and payroll, and says so to an admin', () => {
    const admin: Session = { ...fixtureSession, roles: ['employee', 'admin'] }
    expect(canSeeCompanyBoard(admin)).toBe(false)
    expect(canSeeCompanyBoard({ ...fixtureSession, roles: ['payroll'] })).toBe(true)
    const html = renderSignedIn('/time-off', admin, [feature])
    expect(html).toContain('Só Gente e DP e a folha veem as férias da empresa')
    expect(html).toContain('Ver minhas férias')
    expect(html).not.toContain('href="/time-off"')
    expect(html).not.toContain('Carregando')
  })

  it('opens my time off with the request button and the month mirror with month navigation', () => {
    expect(renderSignedIn('/me/time-off', employee, [feature])).toContain('Pedir férias ou folga')
    const mirror = renderSignedIn('/me/time-clock/month?month=2026-11', employee, [feature])
    expect(mirror).toContain('Novembro de 2026')
    expect(mirror).toContain('href="/me/time-clock/month?month=2026-10"')
    expect(mirror).toContain('href="/me/time-clock/month?month=2026-12"')
  })

  it('lets only the people team and payroll send approved time off to payroll', () => {
    expect(canExport(peopleTeam)).toBe(true)
    expect(canExport({ ...fixtureSession, roles: ['payroll'] })).toBe(true)
    expect(canExport({ ...fixtureSession, roles: ['admin'] })).toBe(false)
    expect(canExport(employee)).toBe(false)
  })

  it('lists my requests with cancel on the pending ones and my balance', () => {
    const html = renderToStaticMarkup(
      <MyRequests
        mine={{
          requests: [
            {
              id: 'r1',
              personId: 'p1',
              kind: 'vacation',
              status: 'pending',
              startDate: '2027-01-04',
              endDate: '2027-01-15',
              requestedStartDate: '2027-01-04',
              requestedEndDate: '2027-01-15',
            },
            {
              id: 'r2',
              personId: 'p1',
              kind: 'day_off',
              status: 'approved',
              startDate: '2026-11-20',
              endDate: '2026-11-20',
              requestedStartDate: '2026-11-20',
              requestedEndDate: '2026-11-20',
            },
          ],
          periods: [
            {
              acquiredFrom: '2025-03-06',
              acquiredTo: '2026-03-05',
              deadline: '2027-03-05',
              entitledDays: 30,
              takenDays: 10,
              remainingDays: 20,
              estimated: false,
            },
          ],
        }}
        onChanged={() => {}}
      />,
    )
    expect(html).toContain('<b>Férias</b><span class="e-muted">4 a 15/jan</span>')
    expect(html).toContain('esperando aprovação')
    expect(html.match(/Cancelar pedido/g)).toHaveLength(1)
    expect(html).toContain('<b>Folga</b><span class="e-muted">20/nov</span>')
    expect(html).toContain('20 dias')
    expect(html).toContain('até 5/mar')
  })

  it('puts my balance and my requests in one card', () => {
    const html = renderToStaticMarkup(<MyRequests mine={mineExample} onChanged={() => {}} />)
    expect(html).toContain('<div class="e-card tm-you">')
    expect(html).toContain('<h2 id="tm-balance">Seu saldo</h2>')
    expect(html).toContain('aria-label="Como o saldo é contado"')
    expect(html).toContain('para tirar até 5/mar')
    expect(html).toContain('em aquisição até 5/mar')
    expect(html).not.toContain('o ideal era')
    const late = {
      ...mineExample,
      periods: mineExample.periods.map((period, index) =>
        index === 0 ? { ...period, preferredBy: '2026-01-05' } : period,
      ),
    }
    expect(renderToStaticMarkup(<MyRequests mine={late} onChanged={() => {}} />)).toContain(
      'para tirar até 5/mar · o ideal era tirar até 5/jan',
    )
    expect(html).not.toContain('Conta só as férias')
    expect(
      renderToStaticMarkup(<MyRequests mine={{ ...mineExample, requests: [] }} onChanged={() => {}} />),
    ).toContain('Nenhum pedido ainda.')
  })

  it('marks an estimated balance and keeps the labor deadline of an employee', () => {
    const [first, current] = mineExample.periods
    const estimated = { ...mineExample, periods: [{ ...first, estimated: true }, current] }
    const html = renderToStaticMarkup(<MyRequests mine={estimated} onChanged={() => {}} />)
    expect(html).toContain('<span class="e-chip e-chip-line">estimado</span>')
    expect(html).toContain('para tirar até 5/mar')
    expect(html.match(/e-chip-line">estimado/g)).toHaveLength(1)
    const known = renderToStaticMarkup(<MyRequests mine={mineExample} onChanged={() => {}} />)
    expect(known).not.toContain('estimado')
  })

  it('warns on the request only when an estimated period still has days', () => {
    const [first, current] = mineExample.periods
    expect(hasEstimatedDays(mineExample.periods)).toBe(false)
    expect(hasEstimatedDays([{ ...first, estimated: true, remainingDays: 0 }, current])).toBe(false)
    expect(hasEstimatedDays([first, { ...current, estimated: true }])).toBe(true)
  })

  it('shows a contractor the balance without deadlines or labor warnings', () => {
    const [first] = mineExample.periods
    const contractor = {
      ...mineExample,
      periods: [{ ...first, deadline: null, preferredBy: null, estimated: true }],
    }
    const html = renderToStaticMarkup(<MyRequests mine={contractor} onChanged={() => {}} />)
    expect(html).toContain('20 dias')
    expect(html).toContain('período de 06/03/2025 a 05/03/2026')
    expect(html).not.toContain('para tirar até')
    expect(html).not.toContain('venceu')
    expect(html).not.toContain('o ideal era')
  })

  it('shows the team with the decisions on top and no side panel', () => {
    const html = renderToStaticMarkup(<MyTeam board={boardExample} today="2026-12-17" onDecided={() => {}} />)
    expect(html).toContain('2 pedidos e 1 férias vencendo')
    expect(html).toContain('class="tm-decisions"')
    expect(html).toContain('Aprovar 4 a 10/jan')
    expect(html).not.toContain('tf-side')
    expect(html).not.toContain('tf-kpis')
    expect(html).toContain('1 pessoa com férias vencendo sem data')
    expect(html).toContain('Davi Serrano: 18 dias até 3/mar')
    expect(html).not.toContain('Lia Fontes: 30 dias')
    expect(html).toMatch(/e-btn-default[^>]*>Ver saldos<\/button>/)
    const onlyDue = renderToStaticMarkup(
      <MyTeam board={{ ...boardExample, pending: [] }} today="2026-12-17" onDecided={() => {}} />,
    )
    expect(onlyDue).toMatch(/e-btn-primary[^>]*>Ver saldos<\/button>/)
    const quiet = renderToStaticMarkup(
      <MyTeam board={emptyBoardExample} today="2026-12-17" onDecided={() => {}} />,
    )
    expect(quiet).toContain('Nenhum pedido esperando você')
    expect(quiet).not.toContain('tm-decisions')
    expect(
      teamStatus({ ...boardExample, pending: boardExample.pending.map((c) => ({ ...c, canDecide: false })) }),
    ).toBe('2 pedidos do time e 1 férias vencendo')
    expect(teamStatus({ ...boardExample, pending: [] })).toBe('1 pessoa com férias vencendo')
    expect(teamStatus({ ...boardExample, balancesDue: [] })).toBe('2 pedidos esperando você')
  })

  it('shows a colleague only the vacation calendar of the team', () => {
    const colleague = { ...emptyBoardExample, minimum: null }
    const html = renderToStaticMarkup(
      <MyTeam board={colleague} today="2026-12-17" leads={false} onDecided={() => {}} />,
    )
    expect(html).toContain('Ninguém do time de férias até')
    expect(html).not.toContain('de folga')
    expect(html).not.toContain('Saldos que vencem')
    expect(html).not.toContain('Nenhum pedido')
  })

  it('filters the company board by a team that has people, asking the server for that team', () => {
    const chart = buildOrgChart({ ...exampleOrg, today: '2026-12-15' })
    const options = teamOptions(chart)
    const staffed = new Set(chart.people.map((person) => person.teamId))
    expect(options.length).toBeGreaterThan(0)
    expect(options.every((option) => staffed.has(option.value))).toBe(true)
    expect(options.map((option) => option.label)).toEqual(
      [...options.map((option) => option.label)].sort((a, b) => a.localeCompare(b, 'pt-BR')),
    )
    expect(boardQuery(null)).toEqual({ scope: 'company' })
    expect(boardQuery('team-1')).toEqual({ scope: 'team', teamId: 'team-1' })
  })
})

describe('team time off by direct link', () => {
  const page = (session: Session) => renderSignedIn('/me/team/time-off', session, [feature])
  it('opens only for who leads someone and sends the others to their own area', () => {
    const employee: Session = { ...fixtureSession, roles: ['employee'], leads: false }
    const peopleTeam: Session = { ...employee, roles: ['employee', 'people_team'] }
    expect(page({ ...peopleTeam, leads: true })).toContain('Férias e folgas do time')
    expect(page(peopleTeam)).not.toContain('Férias e folgas do time')
    expect(timeOffOutsideTeam(peopleTeam)).toBe('/time-off')
    expect(timeOffOutsideTeam(employee)).toBe('/me/time-off')
  })
})

describe('time off form', () => {
  it('asks about selling days and the 13th advance and keeps the notice before vacation', () => {
    const html = renderToStaticMarkup(<TimeOffForm today="2026-12-18" noticeDays={15} onSent={() => {}} />)
    expect(html).toContain('Vai vender dias de férias?')
    expect(html).toContain('Quero receber o adiantamento do 13º junto com as férias')
    expect(html).toContain('Férias começam pelo menos 15 dias depois do pedido.')
  })

  it('says on the request that an estimated balance may change', () => {
    const hint = 'Seu saldo é estimado e pode mudar quando Gente conferir com a folha.'
    expect(
      renderToStaticMarkup(<TimeOffForm today="2026-12-18" estimatedBalance onSent={() => {}} />),
    ).toContain(hint)
    expect(renderToStaticMarkup(<TimeOffForm today="2026-12-18" onSent={() => {}} />)).not.toContain(hint)
  })

  it('leaves the vacation questions out without notice to keep', () => {
    const html = renderToStaticMarkup(<TimeOffForm today="2026-12-18" onSent={() => {}} />)
    expect(html).not.toContain('dias depois do pedido')
  })
})
