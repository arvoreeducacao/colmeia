import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { exampleOrg, examplePeopleIds } from '../../../../src/org/fixtures.js'
import { buildPeopleList, type PeopleGroup, type PeopleList } from '../../../../src/profile/profile.js'
import { renderSignedIn } from '../../app/test-render.js'
import { fixtureSession } from '../../session/fixture-session.js'
import { feature } from './feature.js'
import { filterRows, PeopleContent, parseGroup, peopleMeta } from './people-page.js'

const list = buildPeopleList({ ...exampleOrg, today: '2026-12-15' })
const id = (key: string) => examplePeopleIds[key] as string

const render = (group: PeopleGroup = 'active', data: PeopleList = list) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <PeopleContent list={data} group={group} onGroup={() => undefined} />
    </MemoryRouter>,
  )

describe('people page', () => {
  it('sums the groups in the header', () => {
    expect(peopleMeta(list.counts)).toBe('27 ativas · 1 afastada · 2 chegando')
    expect(peopleMeta({ active: 3, on_leave: 0, left: 4, arriving: 0 })).toBe('3 ativas')
  })

  it('shows a tab per group with its count', () => {
    const html = render()
    expect(html).toContain('aria-pressed="true">Ativas<b class="e-num">27</b></button>')
    expect(html).toContain('Afastadas<b class="e-num">1</b>')
    expect(html).toContain('Saíram em 12 meses<b class="e-num">1</b>')
    expect(html).toContain('Chegando<b class="e-num">2</b>')
  })

  it('lists each person with position, level, team and leader, linking to their pages', () => {
    const html = render()
    expect(html).toContain(`href="/people/${id('lara')}"`)
    expect(html).toContain('<b>Lara Seixas</b>')
    expect(html).toContain('<span class="pp-level">Pleno</span>')
    expect(html).toContain(`href="/people/${id('igor')}" data-discover="true">Igor Pacheco</a>`)
    expect(html).not.toContain('Fábio Lopes')
  })

  it('adds the start date for arrivals and the end date for who left', () => {
    expect(render('arriving')).toContain('<th scope="col">Começa em</th>')
    expect(render('arriving')).toContain('Elisa Cardim')
    expect(render('left')).toContain('<th scope="col">Saiu em</th>')
    expect(render('left')).toContain('30 de nov')
  })

  it('filters by name, position or team, ignoring accents', () => {
    expect(filterRows(list.rows, 'active', 'pedagogic').map((row) => row.name)).toEqual([
      'Cecília Moura',
      'Natália Guedes',
    ])
    expect(filterRows(list.rows, 'active', 'gente e dp').map((row) => row.name)).toEqual([
      'Caetano Ribas',
      'Joana Prates',
      'Marta Quintela',
    ])
  })

  it('says so when a group is empty', () => {
    const empty: PeopleList = { rows: [], counts: { active: 0, on_leave: 0, left: 0, arriving: 0 } }
    expect(render('on_leave', empty)).toContain('Ninguém neste grupo')
  })

  it('reads the group from the address and falls back to active', () => {
    expect(parseGroup('left')).toBe('left')
    expect(parseGroup('nope')).toBe('active')
    expect(parseGroup(null)).toBe('active')
  })

  it('is in the menu at Pessoas', () => {
    expect(feature.nav).toContainEqual({ slot: 'people', to: '/people' })
    expect(renderSignedIn('/people', fixtureSession, [feature])).toContain(
      'aria-current="page" href="/people"',
    )
  })
})
