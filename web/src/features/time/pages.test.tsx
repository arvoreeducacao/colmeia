import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { buildOrgChart } from '../../../../src/org/chart.js'
import { exampleOrg } from '../../../../src/org/fixtures.js'
import { renderSignedIn } from '../../app/test-render.js'
import { fixtureSession } from '../../session/fixture-session.js'
import type { Session } from '../../session/session.js'
import { boardExample, clockExample, emptyBoardExample, mineExample } from './example-data.js'
import { feature } from './feature.js'
import { MonthTable } from './month-mirror.js'
import { MyRequests, MyTeam, teamStatus } from './my-time-off-page.js'
import { boardQuery, canExport, canSeeCompanyBoard, teamOptions } from './people-time-off-page.js'

const employee: Session = { ...fixtureSession, roles: ['employee'] }
const peopleTeam: Session = { ...fixtureSession, roles: ['employee', 'people_team'] }

describe('time pages', () => {
  it('registers the time clock and time off pages in the Eu menu', () => {
    const html = renderSignedIn('/me/time-clock', employee, [feature])
    expect(html).toContain('<h1>Ponto e escritório</h1>')
    expect(html).toContain('href="/me/time-clock/month"')
    expect(html).toContain('href="/me/time-off"')
    expect(html).not.toContain('href="/time-off"')
    expect(html).toContain('Carregando')
  })

  it('shows the company calendar in the Gente e DP menu', () => {
    const html = renderSignedIn('/time-off', peopleTeam, [feature])
    expect(html).toContain('<h1>Férias e ausências</h1>')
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

  it('puts my balance and my requests in one card and says when the balance misses the old vacations', () => {
    const html = renderToStaticMarkup(<MyRequests mine={mineExample} onChanged={() => {}} />)
    expect(html).toContain('<div class="e-card tm-you">')
    expect(html).toContain('<h2 id="tm-balance">Seu saldo</h2>')
    expect(html).toContain('aria-label="Como o saldo é contado"')
    expect(html).toContain('para tirar até 5/mar')
    expect(html).toContain('Conta só as férias pedidas na Colmeia.')
    expect(
      renderToStaticMarkup(<MyRequests mine={{ ...mineExample, imported: true }} onChanged={() => {}} />),
    ).not.toContain('Conta só as férias pedidas na Colmeia.')
    expect(
      renderToStaticMarkup(<MyRequests mine={{ ...mineExample, requests: [] }} onChanged={() => {}} />),
    ).toContain('Nenhum pedido ainda.')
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

  it('hides the month balance while the time clock is not connected', () => {
    const html = renderToStaticMarkup(
      <MonthTable
        mirror={{
          personId: 'p1',
          month: '2026-12',
          days: clockExample.week,
          balanceMinutes: -5280,
          connected: false,
        }}
      />,
    )
    expect(html).toContain('O ponto ainda não está ligado')
    expect(html).not.toContain('Banco do mês')
    expect(html).not.toContain('-88h')
  })

  it('writes the month mirror with balances, days off and missing punches', () => {
    const html = renderToStaticMarkup(
      <MonthTable
        mirror={{
          personId: 'p1',
          month: '2026-12',
          days: clockExample.week,
          balanceMinutes: -45,
          connected: true,
        }}
      />,
    )
    expect(html).toContain('−45min')
    expect(html).toContain('seg, 14 de dez')
    expect(html).toContain('+2min')
    expect(html).toContain('falta batida')
    expect(html).toContain('folga ou feriado')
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
