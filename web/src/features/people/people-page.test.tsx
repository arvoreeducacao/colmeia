import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { exampleOrg, examplePeopleIds } from '../../../../src/org/fixtures.js'
import { buildPeopleList, type PeopleGroup, type PeopleList } from '../../../../src/profile/profile.js'
import { renderSignedIn } from '../../app/test-render.js'
import { fixtureSession } from '../../session/fixture-session.js'
import { feature } from './feature.js'
import {
  filterOptions,
  filterParams,
  filterRows,
  noFilters,
  PeopleContent,
  type PeopleFilters,
  parseFilters,
  parseGroup,
} from './people-page.js'

const list = buildPeopleList({ ...exampleOrg, today: '2026-12-15' })
const id = (key: string) => examplePeopleIds[key] as string

const render = (group: PeopleGroup = 'active', data: PeopleList = list, filters: PeopleFilters = noFilters) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <PeopleContent list={data} group={group} onGroup={() => undefined} filters={filters} />
    </MemoryRouter>,
  )

describe('people page', () => {
  it('sums the groups in the header', () => {
    expect(render()).toContain('<b>27 pessoas ativas</b>, 1 afastada e 2 chegando.')
    const quiet = { ...list, counts: { active: 3, on_leave: 0, left: 4, arriving: 0 } }
    expect(render('active', quiet)).toContain('<b>3 pessoas ativas</b>.')
  })

  it('shows a tab per group with its count', () => {
    const html = render()
    expect(html).toMatch(/aria-checked="true"[^>]*>Ativas<b class="e-num">27<\/b><\/button>/)
    expect(html).toContain('Afastadas<b class="e-num">1</b>')
    expect(html).toContain('Saíram em 12 meses<b class="e-num">1</b>')
    expect(html).toContain('Chegando<b class="e-num">2</b>')
  })

  it('leaves no trace of the leave group when the server names nobody in it', () => {
    const rows = list.rows.map((row) =>
      row.group === 'on_leave' ? { ...row, group: 'active' as const, status: 'active' as const } : row,
    )
    const data = { rows, counts: { ...list.counts, active: 28, on_leave: 0 } }
    for (const group of ['active', 'on_leave'] as const) {
      const html = render(group, data)
      expect(html.toLowerCase()).not.toContain('afastada')
      expect(html).toMatch(/aria-checked="true"[^>]*>Ativas<b class="e-num">28<\/b><\/button>/)
      expect(html).toContain('Hugo Valença')
    }
  })

  it('lists each person with position, level, team and leader, linking to their pages', () => {
    const html = render()
    expect(html).toContain(`href="/people/${id('lara')}"`)
    expect(html).toContain('<b>Lara Seixas</b>')
    expect(html).toContain('<span title="Pleno">Pleno</span>')
    expect(html).toContain(`title="Lara Seixas" href="/people/${id('lara')}"`)
    expect(html).toContain(`href="/people/${id('igor')}" data-discover="true">Igor Pacheco</a>`)
    expect(html).not.toContain('Fábio Lopes')
  })

  it('adds the start date for arrivals and the end date for who left', () => {
    expect(render('arriving')).toContain('title="Ordenar por Começa em">Começa em<svg')
    expect(render('arriving')).toContain('Elisa Cardim')
    expect(render('left')).toContain('title="Ordenar por Saiu em">Saiu em<svg')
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

  it('filters by team and by level on top of the group and the search', () => {
    expect(
      filterRows(list.rows, 'active', '', { team: 'Gente e DP', level: null }).map((row) => row.name),
    ).toEqual(['Caetano Ribas', 'Joana Prates', 'Marta Quintela'])
    const pleno = filterRows(list.rows, 'active', '', { team: null, level: 'Pleno' })
    expect(pleno.length).toBeGreaterThan(0)
    expect(pleno.every((row) => row.level === 'Pleno')).toBe(true)
    expect(filterRows(list.rows, 'active', 'lara', { team: 'Gente e DP', level: null })).toEqual([])
  })

  it('offers only the teams and levels of the group, in alphabetical order', () => {
    const options = filterOptions(list.rows, 'active')
    expect(options.teams).toContain('Gente e DP')
    expect(options.teams).toEqual([...options.teams].sort((a, b) => a.localeCompare(b, 'pt-BR')))
    expect(options.levels).toContain('Pleno')
    expect(filterOptions(list.rows, 'active', { team: 'Time Antigo', level: null }).teams).toContain(
      'Time Antigo',
    )
  })

  it('keeps the group and the filters in the address', () => {
    expect(parseFilters(new URLSearchParams('team=Dados&level=Pleno'))).toEqual({
      team: 'Dados',
      level: 'Pleno',
    })
    expect(parseFilters(new URLSearchParams(''))).toEqual(noFilters)
    expect(filterParams('active', noFilters)).toEqual({})
    expect(filterParams('left', { team: 'Dados', level: null })).toEqual({ group: 'left', team: 'Dados' })
  })

  it('shows the filter bar with the count and a way to clear the filters', () => {
    const plain = render()
    expect(plain).toContain('<legend class="e-visually-hidden">Filtros</legend>')
    expect(plain).toContain('Todos os times')
    expect(plain).toContain('Todas as senioridades')
    expect(plain).toContain('<span class="e-toolbar-count e-num" role="status">27 pessoas</span>')
    expect(plain).not.toContain('Limpar filtros')
    const filtered = render('active', list, { team: 'Gente e DP', level: null })
    expect(filtered).toContain('<span class="e-toolbar-count e-num" role="status">3 pessoas</span>')
    expect(filtered).toContain('Limpar filtros</button>')
    const none = render('active', list, { team: 'Gente e DP', level: 'Estagiário' })
    expect(none).toContain('Ninguém neste grupo com esses filtros.')
  })

  it('says so when a group is empty', () => {
    const empty: PeopleList = { rows: [], counts: { active: 0, on_leave: 0, left: 0, arriving: 0 } }
    const html = render('arriving', empty)
    expect(html).toContain('Ninguém neste grupo')
    expect(html).not.toContain('e-toolbar')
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
