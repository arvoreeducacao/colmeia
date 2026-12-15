import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { buildOrgChart, type ChartPerson, type OrgChart } from '../../../../src/org/chart.js'
import { exampleOrg, examplePeopleIds } from '../../../../src/org/fixtures.js'
import { renderSignedIn } from '../../app/test-render.js'
import { fixtureSession } from '../../session/fixture-session.js'
import { feature } from './feature.js'
import { filterBranches } from './list-view.js'
import { OrgChartContent, orgChartMeta } from './org-chart-page.js'

const chart = buildOrgChart({ ...exampleOrg, today: '2026-12-15' })
const id = (key: string) => examplePeopleIds[key] as string
const render = (view: 'areas' | 'list', data: OrgChart = chart) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <OrgChartContent chart={data} initialView={view} />
    </MemoryRouter>,
  )

describe('org chart page', () => {
  it('sums people and arrivals in the header', () => {
    expect(render('areas')).toContain('<p class="e-top-meta">28 pessoas · 2 chegando</p>')
    expect(orgChartMeta({ headcount: 1, arriving: 0 })).toBe('1 pessoa')
  })

  it('draws the top person, each area with its lead and headcount, and the arrivals', () => {
    const html = render('areas')
    expect(html).toContain('<b>Teresa Vasconcelos</b><small title="CEO">CEO</small>')
    expect(html).toContain('<b>Tecnologia</b><small>Henrique</small>')
    expect(html).toContain(
      '<span aria-hidden="true">8</span><span class="e-visually-hidden">8 pessoas</span>',
    )
    expect(html).toContain('<b>Engenharia</b><small>Igor Pacheco · <span aria-hidden="true">4</span>')
    expect(html).toContain('<span class="org-badge">chega 21 de dez</span>')
    expect(html).toContain('aria-pressed="true">Áreas</button>')
  })

  it('offers zoom controls with names', () => {
    const html = render('areas')
    expect(html).toContain('aria-label="Diminuir"')
    expect(html).toContain('aria-label="Aumentar"')
    expect(html).toContain('aria-label="Tamanho original"')
  })

  it('lists areas, leads and members as nested lists', () => {
    const html = render('list')
    expect(html).toContain(
      '<h3 class="org-list-area">Engenharia<span class="e-muted e-num">4 pessoas</span></h3>',
    )
    expect(html).toContain(
      'Igor Pacheco</a><span class="e-muted">Tech Lead</span><span class="e-chip">lidera o time</span>',
    )
    expect(html).toContain(
      'Elisa Cardim</a><span class="e-muted">Analista de Dados</span><span class="e-chip">chega 21 de dez</span>',
    )
    expect(html).toContain('aria-pressed="true">Lista</button>')
  })

  it('opens the page of a person from the chart and from the list', () => {
    const areas = render('areas')
    expect(areas).toContain(`class="org-node org-link" href="/people/${id('teresa')}"`)
    expect(areas).toContain(`href="/people/${id('henrique')}"`)
    expect(areas).toContain(`href="/people/${id('elisa')}"`)
    const list = render('list')
    expect(list).toContain(
      `<a class="org-row-name" href="/people/${id('lara')}" data-discover="true">Lara Seixas</a>`,
    )
  })

  it('keeps an area without a lead as plain text', () => {
    const [area] = chart.areas
    if (!area) throw new Error('missing area')
    const html = render('areas', {
      ...chart,
      top: null,
      areas: [{ ...area, lead: null, areas: [], arriving: [] }],
    })
    expect(html).toContain(`<div class="org-node org-area"><span class="e-ini" aria-hidden="true"></span>`)
  })

  it('says so when there are no teams yet', () => {
    const empty: OrgChart = { top: null, areas: [], headcount: 0, arriving: 0, people: [] }
    expect(render('areas', empty)).toContain('Nenhum time cadastrado ainda')
  })

  it('is in the menu at Organograma', () => {
    expect(feature.nav).toContainEqual({ slot: 'org_chart', to: '/org-chart' })
    expect(renderSignedIn('/org-chart', fixtureSession, [feature])).toContain(
      'aria-current="page" href="/org-chart"',
    )
  })
})

describe('filterBranches', () => {
  const peopleByTeam = new Map<string, ChartPerson[]>()
  for (const person of chart.people) {
    if (person.teamId) peopleByTeam.set(person.teamId, [...(peopleByTeam.get(person.teamId) ?? []), person])
  }
  const names = (branches: ReturnType<typeof filterBranches>): unknown =>
    branches.map((branch) => [
      branch.area.name,
      branch.members.map((person) => person.name),
      names(branch.children),
    ])

  it('keeps only the path to a matching person', () => {
    expect(names(filterBranches(chart.areas, peopleByTeam, 'seixas'))).toEqual([
      ['Tecnologia', [], [['Engenharia', ['Lara Seixas'], []]]],
    ])
  })

  it('shows a matching area whole', () => {
    expect(names(filterBranches(chart.areas, peopleByTeam, 'logistica'))).toEqual([
      ['Operações', [], [['Logística', ['Ana Júlia Freitas'], []]]],
    ])
  })

  it('keeps everything without a query', () => {
    expect(filterBranches(chart.areas, peopleByTeam, '')).toHaveLength(5)
  })
})
