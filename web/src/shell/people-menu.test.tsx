import { matchRoutes } from 'react-router'
import { describe, expect, it } from 'vitest'
import { features } from '../app/features.js'
import { renderSignedIn } from '../app/test-render.js'
import { fixtureSession } from '../session/fixture-session.js'
import type { Session } from '../session/session.js'
import { activeNavItem, buildNav, menuEntries, navItems, pageTabs, tabLabel } from './nav.js'

const peopleTeam: Session = { ...fixtureSession, roles: ['employee', 'people_team'] }
const payroll: Session = { ...fixtureSession, roles: ['employee', 'payroll'] }
const recipient: Session = { ...fixtureSession, roles: ['employee', 'people_team', 'listening_recipient'] }

const payrollAddresses = [
  '/decide',
  '/openings',
  '/assessments',
  '/admissions',
  '/offboardings',
  '/time-clock',
  '/time-off',
  '/people',
  '/org-chart',
  '/office',
  '/access',
  '/access/systems',
  '/promotions',
]

const peopleTeamAddresses = [
  ...payrollAddresses,
  '/conversations',
  '/indicators',
  '/employer-brand',
  '/probation',
  '/reviews/cycles',
  '/development',
  '/tracks',
  '/climate',
  '/leadership',
  '/policies',
  '/settings',
]

const menu = (session: Session) =>
  buildNav(features, session).people_ops.map(({ label, items }) => [
    label,
    menuEntries(items).map((entry) => entry.label),
  ])

const tabsAt = (session: Session, path: string) =>
  pageTabs(buildNav(features, session), path)?.items.map((item) => [tabLabel(item), item.to])

describe('the Gente e DP menu', () => {
  it('groups the screens of the people team in 12 items', () => {
    expect(menu(peopleTeam)).toEqual([
      [null, ['Para decidir', 'Conversas', 'Indicadores']],
      [
        'Jornada',
        ['Contratação', 'Entradas e saídas', 'Ponto e férias', 'Desenvolvimento', 'Clima e lideranças'],
      ],
      ['Base', ['Pessoas', 'Acessos e sistemas', 'Políticas']],
      [null, ['Configurações']],
    ])
  })

  it('shows payroll only what it could open before', () => {
    expect(menu(payroll)).toEqual([
      [null, ['Para decidir']],
      ['Jornada', ['Contratação', 'Entradas e saídas', 'Ponto e férias', 'Cargos e salários']],
      ['Base', ['Pessoas', 'Acessos e sistemas']],
    ])
    expect(tabsAt(payroll, '/admissions')).toEqual([
      ['Admissões', '/admissions'],
      ['Desligamentos', '/offboardings'],
    ])
  })

  it('keeps the listening channel as an item of its own, only for who receives the reports', () => {
    expect(menu(recipient)[1]?.[1]).toContain('Canal de escuta')
    expect(menu(peopleTeam)[1]?.[1]).not.toContain('Canal de escuta')
    expect(tabsAt(recipient, '/listening')).toBeUndefined()
  })

  it.each([
    ['people team', peopleTeam, peopleTeamAddresses],
    ['payroll', payroll, payrollAddresses],
    ['recipient', recipient, [...peopleTeamAddresses, '/listening']],
  ] as const)(
    'keeps every screen of the %s at its address and lit in the menu',
    (_name, session, addresses) => {
      const nav = buildNav(features, session)
      const routes = features.flatMap((feature) => feature.routes)
      expect(
        navItems(nav, 'people_ops')
          .map((item) => item.to)
          .sort(),
      ).toEqual([...addresses].sort())
      for (const address of addresses) {
        expect(matchRoutes(routes, address), address).not.toBeNull()
        expect(activeNavItem(nav, address)?.to).toBe(address)
      }
    },
  )

  it('opens the grouped screens as tabs, each one at its address', () => {
    expect(tabsAt(peopleTeam, '/openings')).toEqual([
      ['Vagas', '/openings'],
      ['Provas', '/assessments'],
      ['Marca empregadora', '/employer-brand'],
    ])
    expect(tabsAt(peopleTeam, '/probation')).toEqual([
      ['Admissões', '/admissions'],
      ['Experiência', '/probation'],
      ['Desligamentos', '/offboardings'],
    ])
    expect(tabsAt(peopleTeam, '/time-off')).toEqual([
      ['Ponto', '/time-clock'],
      ['Férias e ausências', '/time-off'],
    ])
    expect(tabsAt(peopleTeam, '/development')).toEqual([
      ['Avaliações', '/reviews/cycles'],
      ['PDIs', '/development'],
      ['Trilhas', '/tracks'],
      ['Cargos e salários', '/promotions'],
    ])
    expect(tabsAt(peopleTeam, '/leadership')).toEqual([
      ['Clima', '/climate'],
      ['Lideranças', '/leadership'],
    ])
    expect(tabsAt(peopleTeam, '/office')).toEqual([
      ['Pessoas', '/people'],
      ['Organograma', '/org-chart'],
      ['Escritório e salas', '/office'],
    ])
    expect(tabsAt(peopleTeam, '/access/systems')).toEqual([
      ['Acessos', '/access'],
      ['Sistemas', '/access/systems'],
    ])
  })

  it.each(peopleTeamAddresses.filter((address) => tabsAt(peopleTeam, address)))(
    'draws the tabs on %s with the open one marked',
    (address) => {
      const html = renderSignedIn(address, peopleTeam, features)
      expect(html).toMatch(new RegExp(`<nav class="e-top-tabs".*aria-current="page" href="${address}"`))
    },
  )

  it('keeps the help of a screen next to its tabs', () => {
    expect(renderSignedIn('/leadership', peopleTeam, features)).toContain('aria-label="Lideranças"')
  })
})
