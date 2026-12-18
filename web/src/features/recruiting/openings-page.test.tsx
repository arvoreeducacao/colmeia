import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { renderSignedIn } from '../../app/test-render.js'
import { fixtureSession } from '../../session/fixture-session.js'
import { buildExampleData } from './api/example-data.js'
import { type OpeningStatus, type OpeningsList, openingStatuses } from './api/schemas.js'
import { feature } from './feature.js'
import {
  goalSegments,
  goalShare,
  nowRank,
  OpeningsLoading,
  OpeningsView,
  parseStatus,
  partnersOf,
  searchOpenings,
  teamsOf,
} from './openings-page.js'

const now = new Date(2026, 11, 15, 15, 0)
const data = buildExampleData(now)
const list: OpeningsList = {
  counts: { open: 4, draft: 1, closed: 23 },
  metrics: data.metrics,
  openings: data.rows,
}

const render = (
  props: {
    list?: OpeningsList
    status?: OpeningStatus
    team?: string | null
    partner?: string | null
    busy?: boolean
    query?: string
  } = {},
) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <OpeningsView
        list={props.list ?? list}
        status={props.status ?? 'open'}
        team={props.team ?? null}
        partner={props.partner ?? null}
        now={now}
        busy={props.busy}
        initialQuery={props.query}
        onStatusChange={() => {}}
        onTeamChange={() => {}}
      />
    </MemoryRouter>,
  )

describe('openings list', () => {
  it('shows the status tabs with counts and the four numbers', () => {
    const html = render()
    expect(html).toContain('<h1>Vagas</h1>')
    expect(html).toMatch(/aria-checked="true"[^>]*>Abertas<b class="e-num">4<\/b>/)
    expect(html).toContain('Fechadas<b class="e-num">23</b>')
    expect(html).toContain('vagas abertas</dt><dd class="rc-kpi-value e-num">4</dd>')
    expect(html).toContain('18 <small class="rc-kpi-unit">dias</small>')
    expect(html).toContain('<dd class="rc-kpi-value e-num">1.240</dd>')
    expect(html).toContain('3 <small class="rc-kpi-unit">de 4</small>')
  })

  it('links each opening to its page and shows manager, funnel, goal and now', () => {
    const html = render()
    expect(html).toMatch(
      new RegExp(`href="/openings/${data.rows[0]?.id}"[^>]*><b class="rc-job-title">SDR Júnior</b>`),
    )
    expect(html).toContain('Pedro Almeida')
    expect(html).toContain('412 inscritas')
    expect(html).toContain('31 abordadas')
    expect(html).toContain('Triagem: 412')
    expect(html).toContain('<b class="rc-goal-count e-num">3 de 3</b> em Conversa com líder')
    expect(html).toContain('Atendimento · 3 vagas')
    expect(html).toContain('Espera você: </span>3 decisões esperam seu ok')
    expect(html).toContain(
      'A IA está fazendo: </span><span class="e-ai-shimmer">mandando devolutiva a 174 pessoas</span>',
    )
  })

  it('links the header to the page that asks for a new opening', () => {
    expect(render()).toMatch(
      /<a class="e-btn e-btn-primary e-btn-sm" href="\/openings\/new"[^>]*>.*Nova vaga<\/a>/,
    )
  })

  it('marks a late opening and formats the due date of the others', () => {
    const html = render()
    expect(html).toContain('4 dias atrasada')
    expect(html).toContain('sex, 18/dez')
  })

  it('keeps every due date on one line, also when there is none', () => {
    const undated = { ...list, openings: list.openings.map((row) => ({ ...row, dueDate: null })) }
    expect(render().match(/class="rc-due[ "]/g)).toHaveLength(list.openings.length)
    expect(render({ list: undated })).toContain('<span class="rc-due e-muted">sem prazo</span>')
  })

  it('filters by team and offers every team once', () => {
    expect(teamsOf(data.rows)).toEqual(['Atendimento', 'Design de Produto', 'Engenharia', 'Novos Negócios'])
    const html = render({ team: 'Engenharia' })
    expect(html).toContain('Engenheira de Software Pleno')
    expect(html).not.toContain('SDR Júnior')
    expect(html).toMatch(/role="combobox"[^>]*><span class="e-select-value">Engenharia</)
  })

  it('shows who in People cares for each opening and filters by that person', () => {
    expect(partnersOf(data.rows).map((person) => person.name)).toEqual(['Joana Ribeiro', 'Lucas Prado'])
    const html = render()
    expect(html).toContain('Gente<svg')
    expect(html).toContain('Joana Ribeiro')
    const lucas = partnersOf(data.rows)[1]?.id ?? ''
    const filtered = render({ partner: lucas })
    expect(filtered).toContain('Product Designer')
    expect(filtered).toContain('Atendimento N1')
    expect(filtered).not.toContain('SDR Júnior')
    expect(filtered).toMatch(/role="combobox"[^>]*><span class="e-select-value">Lucas Prado</)
    expect(render({ partner: 'nobody' })).toContain('Nenhuma vaga com essa pessoa de Gente')
  })

  it('searches by opening, team and manager, and counts what is shown', () => {
    const manager = data.rows[0].manager.name
    expect(searchOpenings(data.rows, 'sdr').map((row) => row.title)).toEqual(['SDR Júnior'])
    expect(searchOpenings(data.rows, 'engenharia').every((row) => row.team === 'Engenharia')).toBe(true)
    expect(searchOpenings(data.rows, manager).length).toBeGreaterThan(0)
    expect(searchOpenings(data.rows, '').length).toBe(data.rows.length)
    const html = render({ query: 'sdr' })
    expect(html).toContain('placeholder="Buscar vaga, área ou gestor"')
    expect(html).toMatch(/role="status">1 vaga</)
    expect(html).not.toContain('Engenheira de Software Pleno')
    expect(render({ query: 'nada disso' })).toContain('Nenhuma vaga com essa busca.')
  })

  it('sorts by every column, with the goal as a share and openings waiting on you first', () => {
    const html = render()
    expect(html.match(/e-sort-idle/g)).toHaveLength(7)
    expect(goalShare({ goal: { reached: 1, target: 4, stage: 'Oferta' } } as never)).toBe(0.25)
    expect(goalShare({ goal: { reached: 0, target: 0, stage: 'Oferta' } } as never)).toBe(0)
    expect(nowRank({ now: null } as never)).toBeUndefined()
    expect(nowRank({ now: { kind: 'waiting_on_you', text: '' } } as never)).toBe(0)
  })

  it('explains an empty status and an empty team', () => {
    expect(render({ status: 'closed', list: { ...list, openings: [] } })).toContain('Nenhuma vaga fechada')
    expect(render({ team: 'Jurídico' })).toContain('Nenhuma vaga nesta área')
  })

  it('fills the goal segments up to what was reached', () => {
    expect(goalSegments('row', 1, 3)).toEqual([
      { key: 'row-1', done: true },
      { key: 'row-2', done: false },
      { key: 'row-3', done: false },
    ])
  })

  it('reads the status from the address and falls back to open', () => {
    expect(parseStatus('draft')).toBe('draft')
    expect(parseStatus('weird')).toBe('open')
    expect(parseStatus(null)).toBe('open')
  })

  it('registers the openings page in the menu and shows the example data tag', () => {
    const html = renderSignedIn('/openings', fixtureSession, [feature])
    expect(html).toContain('href="/openings"')
    expect(html).toContain('Carregando')
    expect(render()).toContain('dados de exemplo')
  })
})

describe('openings loading', () => {
  it('draws the tabs, the four numbers and the table on the first load', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <OpeningsLoading status="draft" onStatusChange={() => {}} />
      </MemoryRouter>,
    )
    expect(html).toContain('<h1>Vagas</h1>')
    expect(html).toMatch(/aria-checked="true"[^>]*>Rascunho<i class="sk-bone e-choice-count-bone"/)
    expect(html).toContain('>Abertas<i class="sk-bone e-choice-count-bone" aria-hidden="true"></i></button>')
    expect(html).toContain('>Fechadas<i class="sk-bone e-choice-count-bone" aria-hidden="true"></i></button>')
    expect(html.match(/e-choice-count-bone/g)).toHaveLength(openingStatuses.length)
    expect(html.match(/rc-kpi-value-bone/g)).toHaveLength(4)
    expect(html).toContain('<div class="rc-openings-loading" role="status" aria-busy="true">')
    expect(html).toContain('<table class="e-tbl rc-openings" aria-hidden="true">')
    expect(html).toContain('<th scope="col">Funil</th>')
    expect(html.match(/<tr><td class="rc-opening-cell"><i class="sk-bone rc-bone-title">/g)).toHaveLength(4)
    expect(html.match(/class="rc-bone-funnel"/g)).toHaveLength(4)
  })

  it('keeps the header actions of the loaded list, disabled, so nothing moves when the data arrives', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <OpeningsLoading status="open" onStatusChange={() => {}} />
      </MemoryRouter>,
    )
    expect(html).toContain('e-field e-select rc-select')
    expect(html).toMatch(/<button(?=[^>]*disabled="")(?=[^>]*class="e-select-trigger)/)
    expect(html).toContain('Todas as áreas')
    expect(html).toContain('href="/openings/settings"')
    expect(html).toMatch(
      /<button type="button" class="e-btn e-btn-primary e-btn-sm"[^>]*disabled=""[^>]*>.*Nova vaga<\/button>/,
    )
  })

  it('draws the four numbers and the table cells with the same structure as the loaded list', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <OpeningsLoading status="open" onStatusChange={() => {}} />
      </MemoryRouter>,
    )
    expect(html).toContain('<div class="rc-kpis rc-kpis-loading" aria-hidden="true">')
    expect(
      html.match(/<span class="rc-kpi-value"><i class="sk-bone rc-kpi-value-bone"><\/i><\/span>/g),
    ).toHaveLength(4)
    expect(html.match(/<td data-label="Gestor">/g)).toHaveLength(4)
    expect(html.match(/<td data-label="Agora">/g)).toHaveLength(4)
  })

  it('keeps the previous openings on screen while the next tab loads', () => {
    const html = render({ status: 'draft', busy: true })
    expect(html).toMatch(/aria-checked="true"[^>]*>Rascunho<b class="e-num">1<\/b>/)
    expect(html).toContain(
      '<div class="e-body e-busy" aria-busy="true"><div class="e-toolbar rc-openings-toolbar">',
    )
    expect(html).toContain('<table class="e-tbl e-data rc-openings">')
    expect(html).toContain('SDR Júnior')
    expect(html).toContain('<span class="e-busy-bar" aria-hidden="true"></span>')
    expect(html).not.toContain('sk-table')
  })

  it('drops the busy state once the tab has loaded', () => {
    const html = render()
    expect(html).toContain('<div class="e-body e-busy"><div class="e-toolbar rc-openings-toolbar">')
    expect(html).not.toContain('e-busy-bar')
  })
})

describe('openings page settings', () => {
  it('links the recruiting settings from the header', () => {
    expect(render()).toMatch(
      /<a class="e-btn e-btn-default e-btn-sm" href="\/openings\/settings"[^>]*>.*Configurações<\/a>/,
    )
  })
})
