import { matchRoutes } from 'react-router'
import { describe, expect, it } from 'vitest'
import { features } from '../app/features.js'
import { renderSignedIn } from '../app/test-render.js'
import { fixtureSession } from '../session/fixture-session.js'
import type { Session } from '../session/session.js'
import { accountItems, activeNavItem, buildNav, menuEntries, navItems, pageTabs, tabLabel } from './nav.js'
import { sumCounts } from './nav-counts.js'

const person: Session = { ...fixtureSession, roles: ['employee'], leads: false }
const leader: Session = { ...person, leads: true }
const recipient: Session = { ...person, roles: ['employee', 'listening_recipient'] }

const addressesBefore = [
  '/me/team',
  '/me/leadership',
  '/me/openings',
  '/me/team/reviews',
  '/me/team/development',
  '/me/team/time-off',
  '/me/team/climate',
  '/me/journey',
  '/me/time-clock',
  '/me/conversations',
  '/me/feedback',
  '/me/time-off',
  '/me/office',
  '/me/requests',
  '/me/tracks',
  '/me/reviews',
  '/me/development',
  '/me/referrals',
  '/me/policies',
  '/me/data',
  '/me/memory',
  '/me/slack',
]

const labels = (session: Session, group: 'my_team' | 'me') =>
  menuEntries(buildNav(features, session).me.find(({ id }) => id === group)?.items ?? []).map(
    (entry) => entry.label,
  )

const tabsAt = (session: Session, path: string) =>
  pageTabs(buildNav(features, session), path)?.items.map((item) => [tabLabel(item), item.to])

describe('the Eu menu', () => {
  it('groups the screens in few items', () => {
    expect(labels(leader, 'my_team')).toEqual(['Pessoas', '1:1 e feedback', 'Avaliações e PDIs', 'Vagas'])
    const mine = [
      'Minha jornada',
      'Ponto e férias',
      'Escritório e salas',
      'Conversas e feedback',
      'Meu desenvolvimento',
      'Pedidos e benefícios',
      'Indicações',
      'Regras e políticas',
    ]
    expect(labels(leader, 'me')).toEqual(mine)
    expect(labels(person, 'my_team')).toEqual([])
    expect(labels(person, 'me')).toEqual(mine)
    expect(labels(recipient, 'me')).toEqual([...mine, 'Canal de escuta'])
  })

  it('shows the time clock only to who punches it here', () => {
    const withoutClock: Session = { ...person, clock: false }
    expect(labels(withoutClock, 'me')).toEqual([
      'Minha jornada',
      'Férias e folgas',
      'Escritório e salas',
      'Conversas e feedback',
      'Meu desenvolvimento',
      'Pedidos e benefícios',
      'Indicações',
      'Regras e políticas',
    ])
    expect(tabsAt(withoutClock, '/me/time-off')).toBeUndefined()
    expect(
      matchRoutes(
        features.flatMap((feature) => feature.routes),
        '/me/time-clock',
      ),
    ).not.toBeNull()
  })

  it('keeps every screen of the old menu at its address and lit in the menu', () => {
    const nav = buildNav(features, leader)
    const routes = features.flatMap((feature) => feature.routes)
    expect(
      navItems(nav, 'me')
        .map((item) => item.to)
        .sort(),
    ).toEqual([...addressesBefore].sort())
    for (const address of addressesBefore) {
      expect(matchRoutes(routes, address), address).not.toBeNull()
      expect(activeNavItem(nav, address)?.to).toBe(address)
    }
  })

  it('puts the data of the person, the memory and Slack under the name', () => {
    expect(accountItems(buildNav(features, person)).map((item) => item.to)).toEqual([
      '/me/data',
      '/me/memory',
      '/me/slack',
    ])
  })

  it('opens the grouped screens as tabs, each one at its address', () => {
    expect(tabsAt(leader, '/me/team/time-off')).toEqual([
      ['Pessoas', '/me/team'],
      ['Férias', '/me/team/time-off'],
      ['Clima', '/me/team/climate'],
    ])
    expect(tabsAt(leader, '/me/team/reviews')).toEqual([
      ['Avaliações', '/me/team/reviews'],
      ['PDIs', '/me/team/development'],
    ])
    expect(tabsAt(person, '/me/time-clock')).toEqual([
      ['Ponto', '/me/time-clock'],
      ['Férias e folgas', '/me/time-off'],
    ])
    expect(tabsAt(person, '/me/conversations')).toEqual([
      ['Minhas conversas', '/me/conversations'],
      ['Feedback', '/me/feedback'],
    ])
    expect(tabsAt(person, '/me/development')).toEqual([
      ['Avaliações', '/me/reviews'],
      ['PDI', '/me/development'],
      ['Trilhas', '/me/tracks'],
    ])
  })

  it('has no tabs on a screen of its own or on a page inside a tab', () => {
    for (const path of ['/me/referrals', '/me/data', '/me/team/reviews/c-1', '/me/time-clock/month'])
      expect(tabsAt(leader, path)).toBeUndefined()
    expect(tabsAt(person, '/me/team')).toBeUndefined()
  })

  it('shows the tabs in place of the title and keeps the title for screen readers', () => {
    const html = renderSignedIn('/me/time-off', person, features)
    expect(html).toContain('<h1 class="e-visually-hidden">Férias e folgas</h1>')
    expect(html).toContain('<nav class="e-top-tabs" aria-label="Ponto e férias">')
    expect(html).toMatch(/aria-current="page" href="\/me\/time-off"[^>]*>Férias e folgas</)
    expect(html).toContain('class="on" aria-current="page" href="/me/time-clock"')
    expect(renderSignedIn('/me/conversations', person, features)).toContain(
      'aria-label="Conversas e feedback"',
    )
    expect(renderSignedIn('/me/referrals', person, features)).not.toContain('e-top-tabs')
  })

  it('sums the counts of the tabs and is strong when one of them is', () => {
    const items = navItems(buildNav(features, person), 'me')
    expect(sumCounts(items, { my_reviews: 1, my_tracks: 2 })).toEqual({ count: 3, strong: false })
    expect(sumCounts(items, { my_reviews: 1, my_feedback: 2 })).toEqual({ count: 3, strong: true })
    expect(sumCounts(items, { my_feedback: 0 })).toEqual({ count: 0, strong: false })
  })
})
