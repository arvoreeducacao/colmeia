import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { exampleOrg, examplePeopleIds } from '../../../../src/org/fixtures.js'
import { buildMyTeam, type MyTeam, type TeamMember } from '../../../../src/profile/team.js'
import { renderSignedIn } from '../../app/test-render.js'
import { fixtureSession } from '../../session/fixture-session.js'
import { leadsSomeone } from '../../session/session.js'
import { exampleReviewsToSign } from '../reviews/performance-example.js'
import { boardExample } from '../time/example-data.js'
import { feature } from './feature.js'
import { MyTeamContent, memberActionLines, memberDetails } from './my-team-page.js'
import { buildTeamActions, type MemberActions, type TeamActions } from './team-actions.js'
import { examplePeriods } from './team-actions-example.js'

const today = '2026-12-15'
const id = (key: string) => examplePeopleIds[key] as string
const teamOf = (key: string) => buildMyTeam({ ...exampleOrg, viewerId: id(key), today })

const render = (team: MyTeam, viewerId: string, actions?: TeamActions) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <MyTeamContent team={team} viewerId={viewerId} today={today} actions={actions} />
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

  it('shows what waits for the leader on each member, with a link to where they act', () => {
    const actions = buildTeamActions({
      pending: boardExample.pending,
      reviews: exampleReviewsToSign(),
      periods: examplePeriods(),
    })
    const html = render(teamOf('marta'), id('marta'), actions)
    expect(html).toContain('Pedido de férias ou folga para aprovar')
    expect(html).toContain('href="/me/team/time-off"')
    expect(html).toContain('Avaliação para assinar')
    expect(html).toContain(
      'href="/me/team/reviews/5b2d8f4a-6c1e-4a3b-9d7f-1e3c5a7b9d01?review=a0b1c2d3-4e5f-4a6b-8c7d-9e0f1a2b3c4d"',
    )
    expect(html).toContain('Decisão da experiência até 24 de dez')
    expect(html).toContain(`href="/people/${id('caetano')}"`)
  })

  it('keeps the card as it was for a member with nothing waiting', () => {
    const html = render(teamOf('marta'), id('marta'), {})
    expect(html).not.toContain('mt-actions')
  })

  it('writes one line per pending item, in the order the leader meets them', () => {
    const actions: MemberActions = {
      timeOff: 2,
      review: { cycleId: 'cycle-1', reviewId: 'review-1' },
      probation: { state: 'overdue', date: '2026-12-10' },
    }
    expect(memberActionLines(member({}), actions)).toEqual([
      {
        key: 'time-off',
        status: 'warn',
        text: '2 pedidos de férias ou folga para aprovar',
        to: '/me/team/time-off',
      },
      {
        key: 'review',
        status: 'warn',
        text: 'Avaliação para assinar',
        to: '/me/team/reviews/cycle-1?review=review-1',
      },
      {
        key: 'probation',
        status: 'risk',
        text: 'Decisão da experiência atrasada, era até 10 de dez',
        to: `/people/${id('lara')}`,
      },
    ])
    expect(memberActionLines(member({}), undefined)).toEqual([])
    expect(memberActionLines(member({}), { timeOff: 0, review: null, probation: null })).toEqual([])
  })
})

describe('team actions', () => {
  const personId = id('lara')
  const [first] = boardExample.pending as [(typeof boardExample.pending)[number]]
  const card = { ...first, personId }

  it('counts only the time off requests the leader can decide', () => {
    const actions = buildTeamActions({
      pending: [card, card, { ...card, canDecide: false }],
      reviews: [],
      periods: [],
    })
    expect(actions[personId]?.timeOff).toBe(2)
  })

  it('keeps only reviews waiting for the leader signature', () => {
    const [{ row, cycleId }] = exampleReviewsToSign() as [ReturnType<typeof exampleReviewsToSign>[number]]
    const actions = buildTeamActions({
      pending: [],
      reviews: [
        { cycleId, row: { ...row, status: 'signed' } },
        { cycleId, row },
      ],
      periods: [],
    })
    const caetano = actions[id('caetano')]
    expect(caetano?.review).toEqual({ cycleId, reviewId: row.id })
  })

  it('tells overdue, waiting and running probation apart and uses the decision date', () => {
    const [period] = examplePeriods() as [ReturnType<typeof examplePeriods>[number]]
    const state = (change: Partial<typeof period>) =>
      buildTeamActions({ pending: [], reviews: [], periods: [{ ...period, ...change }] })[id('caetano')]
        ?.probation
    expect(state({})).toEqual({ state: 'waiting', date: '2026-12-24' })
    expect(state({ waitingDecision: false })).toEqual({ state: 'running', date: '2026-12-24' })
    expect(state({ overdue: true })).toEqual({ state: 'overdue', date: '2026-12-24' })
    expect(state({ current: null, waitingDecision: false })).toEqual({ state: 'running', date: '2026-12-24' })
    expect(state({ status: 'ended' })).toBeUndefined()
  })

  it('matches the numbers in the menu with the lines on the cards', () => {
    const team = teamOf('marta')
    const members = new Set(team.sections.flatMap((section) => section.people.map((person) => person.id)))
    const reviews = exampleReviewsToSign()
    const actions = buildTeamActions({
      pending: boardExample.pending,
      reviews,
      periods: examplePeriods(),
    })
    const onCards = (pick: (actions: MemberActions) => number) =>
      Object.entries(actions).reduce(
        (sum, [personId, memberActions]) => sum + (members.has(personId) ? pick(memberActions) : 0),
        0,
      )
    expect(onCards((memberActions) => memberActions.timeOff)).toBe(boardExample.stats.pendingToDecide)
    expect(boardExample.pending.every((card) => members.has(card.personId))).toBe(true)
    expect(onCards((memberActions) => (memberActions.review ? 1 : 0))).toBe(reviews.length)
    expect(reviews.every(({ row }) => row.person && members.has(row.person.id))).toBe(true)
  })

  it('lets the whole action row be one link with a caret at the end', () => {
    const actions = buildTeamActions({
      pending: boardExample.pending,
      reviews: exampleReviewsToSign(),
      periods: examplePeriods(),
    })
    const html = render(teamOf('marta'), id('marta'), actions)
    const rows = html.match(/<a class="mt-action"[^>]*>.*?<\/a>/g) ?? []
    expect(rows).toHaveLength(4)
    for (const row of rows) {
      expect(row).toContain('<span class="mt-action-text">')
      expect(row).toContain('mt-action-caret')
    }
  })
})
