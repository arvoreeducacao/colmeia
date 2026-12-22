import { describe, expect, it } from 'vitest'
import type { Feature } from '../app/feature.js'
import { fixtureSession } from '../session/fixture-session.js'
import type { Session } from '../session/session.js'
import { activeNavItem, buildNav, defaultMode, homePath, matchesPath, modeHome, navItems } from './nav.js'

const peopleTeam: Session = { ...fixtureSession, roles: ['employee', 'people_team'] }
const employee: Session = { ...fixtureSession, roles: ['employee'] }
const leader: Session = {
  ...employee,
  person: { ...employee.person, id: '0b6f0b7e-1f8e-4d55-9a7b-2c1d3e4f5a6b' },
}
const leaders = new Set([leader.person.id])

const features: Feature[] = [
  {
    id: 'org',
    routes: [],
    nav: [
      { slot: 'office', to: '/office' },
      { slot: 'org_chart', to: '/org-chart' },
    ],
  },
  {
    id: 'profile',
    routes: [],
    nav: [
      { slot: 'people', to: '/people' },
      { slot: 'my_team', to: '/me/team', visible: (session) => leaders.has(session.person.id) },
      { slot: 'my_data', to: '/me/data' },
      { slot: 'my_journey', to: '/me/journey' },
    ],
  },
  { id: 'recruiting', routes: [], nav: [{ slot: 'openings', to: '/openings' }] },
  { id: 'settings', routes: [], nav: [{ slot: 'settings', to: '/settings' }] },
]

describe('buildNav', () => {
  it('orders groups and items as the approved menu, whatever the feature order', () => {
    const nav = buildNav(features, peopleTeam)
    expect(nav.people_ops.map((group) => group.id)).toEqual(['journey', 'base', 'footer'])
    expect(navItems(nav, 'people_ops').map((item) => item.label)).toEqual([
      'Vagas',
      'Pessoas',
      'Organograma',
      'Escritório e salas',
      'Configurações',
    ])
  })

  it('labels groups and leaves the me group without a label', () => {
    const nav = buildNav(features, peopleTeam)
    expect(nav.people_ops[0]?.label).toBe('Jornada')
    expect(nav.me[0]?.label).toBeNull()
  })

  it('hides the people ops menu from an employee', () => {
    const nav = buildNav(features, employee)
    expect(nav.people_ops).toEqual([])
    expect(navItems(nav).map((item) => item.slot)).toEqual(['my_journey', 'my_data'])
  })

  it('shows an entry only to whom its visible rule allows', () => {
    expect(navItems(buildNav(features, leader), 'me').map((item) => item.label)).toEqual([
      'Pessoas',
      'Minha jornada',
      'Meus dados',
    ])
  })

  it('opens the Eu menu with the Meu time group for a leader', () => {
    const nav = buildNav(features, leader)
    expect(nav.me.map((group) => [group.id, group.label])).toEqual([
      ['my_team', 'Meu time'],
      ['me', 'Eu'],
      ['account', null],
    ])
    expect(buildNav(features, employee).me.map((group) => [group.id, group.label])).toEqual([
      ['me', null],
      ['account', null],
    ])
  })

  it('refuses two features in the same slot', () => {
    const twice: Feature[] = [...features, { id: 'other', routes: [], nav: [{ slot: 'people', to: '/x' }] }]
    expect(() => buildNav(twice, peopleTeam)).toThrow('nav slot people is registered twice')
  })
})

describe('matchesPath', () => {
  it('matches the path and its children, not a longer sibling', () => {
    expect(matchesPath('/people', '/people')).toBe(true)
    expect(matchesPath('/people', '/people/123')).toBe(true)
    expect(matchesPath('/people', '/people-ops')).toBe(false)
  })
})

describe('activeNavItem', () => {
  it('keeps the menu item lit on a child page', () => {
    const nav = buildNav(features, peopleTeam)
    expect(activeNavItem(nav, '/people/123')?.slot).toBe('people')
  })

  it('lights the entry that also covers a path outside its own', () => {
    const nav = buildNav(
      [{ id: 'reviews', routes: [], nav: [{ slot: 'performance', to: '/cycles', also: ['/history'] }] }],
      peopleTeam,
    )
    expect(activeNavItem(nav, '/history/reviews/1')?.mode).toBe('people_ops')
    expect(activeNavItem(nav, '/histories')).toBeUndefined()
  })

  it('finds nothing outside the menu', () => {
    expect(activeNavItem(buildNav(features, peopleTeam), '/nowhere')).toBeUndefined()
  })
})

describe('home', () => {
  it('starts the people team on their first page and employees on theirs', () => {
    expect(homePath(buildNav(features, peopleTeam), peopleTeam)).toBe('/openings')
    expect(homePath(buildNav(features, employee), employee)).toBe('/me/journey')
  })

  it('never uses a footer link as the home of a mode', () => {
    const onlySettings: Feature[] = [
      { id: 'settings', routes: [], nav: [{ slot: 'settings', to: '/settings' }] },
    ]
    expect(modeHome(buildNav(onlySettings, peopleTeam), 'people_ops')).toBeUndefined()
  })

  it('has no home when no feature registered a page', () => {
    expect(homePath(buildNav([], peopleTeam), peopleTeam)).toBeUndefined()
  })

  it('picks the people ops mode first for the people team', () => {
    expect(defaultMode(peopleTeam)).toBe('people_ops')
    expect(defaultMode(employee)).toBe('me')
  })
})
