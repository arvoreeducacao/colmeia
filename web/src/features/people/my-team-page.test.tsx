import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { exampleOrg, examplePeopleIds } from '../../../../src/org/fixtures.js'
import { buildMyTeam, type MyTeam, type TeamMember } from '../../../../src/profile/team.js'
import { renderSignedIn } from '../../app/test-render.js'
import { fixtureSession } from '../../session/fixture-session.js'
import { leadsSomeone } from '../../session/session.js'
import { feature } from './feature.js'
import { MyTeamContent, memberDetails } from './my-team-page.js'

const today = '2026-12-15'
const id = (key: string) => examplePeopleIds[key] as string
const teamOf = (key: string) => buildMyTeam({ ...exampleOrg, viewerId: id(key), today })

const render = (team: MyTeam, viewerId: string) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <MyTeamContent team={team} viewerId={viewerId} today={today} />
    </MemoryRouter>,
  )

const member = (overrides: Partial<TeamMember>): TeamMember => ({
  id: id('lara'),
  name: 'Lara Seixas',
  preferredName: null,
  positionTitle: 'Engenheira de Software',
  teamName: 'Engenharia',
  status: 'active',
  startDate: '2024-09-02',
  group: 'active',
  reportsCount: 0,
  ...overrides,
})

describe('my team page', () => {
  it('shows the people who report to the viewer first, then each leader below', () => {
    const html = render(teamOf('jorge'), id('jorge'))
    const direct = html.indexOf('Com você')
    const livia = html.indexOf('Com Lívia Moraes')
    const sofia = html.indexOf('Com Sofia Rangel')
    expect(direct).toBeGreaterThan(-1)
    expect(livia).toBeGreaterThan(direct)
    expect(sofia).toBeGreaterThan(livia)
    expect(html).toContain('<span class="pp-h-meta e-num">2 pessoas</span>')
  })

  it('links every person to their page', () => {
    const html = render(teamOf('jorge'), id('jorge'))
    for (const key of ['livia', 'sofia', 'diego', 'murilo', 'clara']) {
      expect(html).toContain(`href="/people/${id(key)}"`)
    }
    expect(html).toContain('<b class="mt-card-name">Diego Farias</b><small>SDR</small>')
  })

  it('says how long each person has been here, how many they lead, and who is away or arriving', () => {
    expect(memberDetails(member({}), today)).toEqual(['2 anos e 3 meses de casa'])
    expect(memberDetails(member({ reportsCount: 4 }), today)).toEqual([
      '2 anos e 3 meses de casa',
      'lidera 4 pessoas',
    ])
    expect(memberDetails(member({ group: 'on_leave', status: 'on_leave' }), today)).toEqual([
      'Em afastamento',
    ])
    expect(
      memberDetails(member({ group: 'arriving', status: 'candidate_hired', startDate: '2027-01-05' }), today),
    ).toEqual(['Chega 5 de jan'])
    expect(memberDetails(member({ status: 'onboarding', startDate: '2026-12-01' }), today)).toEqual([
      'Em admissão',
    ])
  })

  it('offers the viewer their own page when nobody reports to them', () => {
    const html = render(teamOf('lara'), id('lara'))
    expect(html).toContain('Ninguém responde a você')
    expect(html).toContain(`href="/people/${id('lara')}"`)
    expect(html).toContain('Ver minha página')
  })

  it('is in the Eu menu at Meu time', () => {
    expect(feature.nav).toContainEqual({ slot: 'my_team', to: '/me/team', visible: leadsSomeone })
    expect(renderSignedIn('/me/team', fixtureSession, [feature])).toContain('Carregando o seu time')
  })
})
