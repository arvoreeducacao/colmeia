import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { buildOrgChart, type ChartPerson, type OrgChart } from '../../../../src/org/chart.js'
import { exampleOrg, examplePeopleIds } from '../../../../src/org/fixtures.js'
import { renderSignedIn } from '../../app/test-render.js'
import { fixtureSession } from '../../session/fixture-session.js'
import { allAreaIds } from './chart-tree.js'
import { ChartView } from './chart-view.js'
import { chartZoomPercent } from './chart-viewport.js'
import { feature } from './feature.js'
import { filterBranches } from './list-view.js'
import { OrgChartContent, orgChartMeta } from './org-chart-page.js'

const chart = buildOrgChart({ ...exampleOrg, today: '2026-12-15' })
const id = (key: string) => examplePeopleIds[key] as string
const area = (name: string) => {
  const visit = (areas: OrgChart['areas']): OrgChart['areas'][number] | undefined => {
    for (const item of areas) {
      if (item.name === name) return item
      const inside = visit(item.areas)
      if (inside) return inside
    }
    return undefined
  }
  const found = visit(chart.areas)
  if (!found) throw new Error(`missing area ${name}`)
  return found
}
const renderTree = (expanded: ReadonlySet<string>, query = '') =>
  renderToStaticMarkup(
    <MemoryRouter>
      <ChartView chart={chart} query={query} expanded={expanded} onToggle={() => undefined} />
    </MemoryRouter>,
  )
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

  it('draws the top person and each area with its lead and headcount, with the first level open', () => {
    const html = render('areas')
    expect(html).toContain('<b>Teresa Vasconcelos</b><small title="CEO">CEO</small>')
    expect(html).toContain('<b>Tecnologia</b><small>Henrique</small>')
    expect(html).toContain(
      '<span aria-hidden="true">8</span><span class="e-visually-hidden">8 pessoas</span>',
    )
    expect(html).toContain('<b>Engenharia</b><small>Igor Pacheco · <span aria-hidden="true">4</span>')
    expect(html).not.toContain('<span class="org-badge">chega 21 de dez</span>')
    expect(html).toContain('aria-pressed="true">Áreas</button>')
  })

  it('opens and closes each area with a button that says what is inside', () => {
    const technology = area('Tecnologia')
    const data = area('Dados')
    const closed = renderTree(new Set([technology.id]))
    expect(closed).toContain(
      `aria-expanded="true" aria-controls="org-branch-${technology.id}" aria-label="Tecnologia: 3 áreas"`,
    )
    expect(closed).toContain(`<ul class="org-kids" id="org-branch-${technology.id}">`)
    expect(closed).toMatch(/aria-expanded="false" aria-label="Dados: \d+ pessoas?"/)
    expect(closed).not.toContain(`id="org-branch-${data.id}"`)
    const open = renderTree(new Set([technology.id, data.id]))
    expect(open).toContain(`<ul class="org-kids" id="org-branch-${data.id}">`)
    expect(open).toContain('<li class="org-kid-arriving"><a class="org-node org-link org-arriving" href')
    expect(open).toContain('<span class="org-badge">chega 21 de dez</span>')
    expect(open).toContain(`href="/people/${id('elisa')}"`)
  })

  it('draws every level when everything is open', () => {
    const html = renderTree(allAreaIds(chart))
    expect(html).toContain('<b>Lara Seixas</b>')
    expect(html.match(/aria-expanded="false"/g)).toBeNull()
  })

  it('offers buttons to open and close every area', () => {
    const html = render('areas')
    expect(html).toContain('Abrir tudo</button>')
    expect(html).toContain('Fechar tudo</button>')
    expect(html).toContain('<section class="org-canvas" aria-label="Organograma por áreas" tabindex="0">')
  })

  it('offers zoom controls with names', () => {
    const html = render('areas')
    expect(html).toContain('aria-label="Diminuir"')
    expect(html).toContain('aria-label="Aumentar"')
    expect(html).toContain('aria-label="Caber na tela"')
    expect(html).toContain('<output class="org-zoom-level" aria-live="polite">100%</output>')
    expect(chartZoomPercent(0.75)).toBe('75%')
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
