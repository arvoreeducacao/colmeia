import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { boardExample, emptyBoardExample } from './example-data.js'
import {
  BalancesTable,
  BoardHead,
  type BoardView,
  balancesPageSize,
  matchesName,
  TimeOffBoard,
} from './time-off-board.js'

const render = (board = boardExample, options: { query?: string; view?: BoardView } = {}) =>
  renderToStaticMarkup(
    <TimeOffBoard
      board={board}
      query={options.query}
      initialView={options.view}
      today="2026-12-17"
      onDecided={() => {}}
    />,
  )

describe('time off board', () => {
  it('shows the numbers of the window as one sentence', () => {
    const html = renderToStaticMarkup(<BoardHead board={boardExample} />)
    expect(html).toContain('<h2 class="tf-head-title">Férias e ausências</h2>')
    expect(html).toContain(
      '<p class="tf-head-summary"><b>2 pedidos para aprovar</b>, 1 férias aprovadas até 10/jan e 2 saldos vencendo em 90 dias. O mínimo é de 3 de 4 pessoas por dia.</p>',
    )
    expect(renderToStaticMarkup(<BoardHead loading />)).toContain('tf-head-bone')
  })

  it('draws the calendar as a table with every day headed and spanning bars', () => {
    const html = render()
    expect(html).toContain('Calendário de férias e folgas de 14 de dez a 10 de jan')
    expect(html).toContain('<th scope="colgroup" colSpan="18" class="tf-month">dezembro</th>')
    expect(html).toContain('<th scope="colgroup" colSpan="10" class="tf-month">janeiro</th>')
    expect(html.match(/class="tf-dn"/g)).toHaveLength(28)
    expect(html).toContain('<th scope="col" class="tf-dh is-today">')
    expect(html).toContain('title="Feriado"')
    expect(html).toContain('25 de dez, feriado')
    expect(html).toContain('<th scope="row" class="tf-nm"><span class="tf-name" title="Lia Fontes">')
    expect(html).toContain('<div class="tf-cal"><table style="min-width:1040px">')
    expect(html).toContain('colSpan="10"')
    expect(html).toContain('<span class="tf-bar tf-pend" title="Pedido · 10 dias">Pedido · 10 dias</span>')
    expect(html).toContain('tf-bar tf-conf')
    expect(html).toContain(', pedido que deixa o time abaixo do mínimo')
    expect(html).toContain('<span class="tf-bar tf-ok" title="Férias · 9 dias">')
  })

  it('counts who is at work only on the days someone is away and flags the days below the minimum', () => {
    const html = render()
    expect(html).toContain('No trabalho')
    expect(html).toContain('aria-label="Como contamos quem está no trabalho"')
    expect(html).not.toContain('4 no trabalho')
    expect(html.match(/class="tf-lo"/g)).toHaveLength(3)
    expect(html).toContain('2 no trabalho, abaixo do mínimo')
    const nobodyAway = render({ ...boardExample, coverage: emptyBoardExample.coverage })
    expect(nobodyAway).not.toContain('No trabalho')
  })

  it('says nobody is away instead of drawing empty rows, with the holidays of the window', () => {
    const html = render(emptyBoardExample)
    expect(html).not.toContain('class="tf-cal"')
    expect(html).toContain('Ninguém do time de férias ou de folga até 10/jan')
    expect(html).toContain('Feriados no período: 25/dez e 1/jan.')
    expect(html).toContain('4 pessoas')
    expect(html).not.toContain('tf-legend')
  })

  it('says nothing about where the vacations came from', () => {
    expect(render({ ...boardExample, imported: false })).not.toContain('planilha')
  })

  it('shows in the legend only the looks on screen, plus weekends and holidays', () => {
    const html = render()
    expect(html).toContain('pedido que deixa o time abaixo do mínimo')
    expect(html).toContain('fim de semana')
    expect(html).not.toContain('<b class="tf-sw tf-off"></b>')
  })

  it('keeps the pending requests at the side, with their choices', () => {
    const html = render()
    expect(html).toContain('<aside class="tf-side" aria-label="Pedidos para decidir">')
    expect(html).toContain('Esperando você')
    expect(html).toContain('21 a 30/dez · 10 dias')
    expect(html).toContain('Aprovar 4 a 10/jan')
    expect(html).toContain('Como pediu')
    expect(html).not.toContain('Férias marcadas')
  })

  it('switches between the calendar and a sortable table of the balances due', () => {
    expect(render()).toContain('Saldos que vencem<b class="e-num">2</b>')
    const html = render(boardExample, { view: 'balances' })
    expect(html).not.toContain('class="tf-cal"')
    expect(html).toContain('<table class="e-tbl e-data tf-balances e-stack">')
    expect(html).toContain('aria-sort="ascending"><button type="button" class="e-sort"')
    expect(html).toContain('12/jan a 10/fev')
    expect(html).toContain('ainda sem data')
    expect(html).toContain('18 dias')
    expect(html).toContain('3/mar')
    expect(html).toMatch(
      /<span class="e-help"><button [^>]*class="e-help-button" aria-label="Como os saldos vencem"/,
    )
  })

  it('marks an estimated balance in the table and in the warning', () => {
    const [first, second] = boardExample.balancesDue
    const balances = [first, { ...second, estimated: true }]
    const html = renderToStaticMarkup(<BalancesTable balances={balances} />)
    expect(html.match(/e-chip-line">estimado/g)).toHaveLength(1)
    expect(html).toMatch(/aria-label="O que é saldo estimado"/)
    expect(html).toContain('class="e-tbl e-data tf-balances e-stack"')
    expect(html).toContain('data-label="Férias marcadas"')
  })

  it('pages the balances 50 at a time when the team is large', () => {
    const one = boardExample.balancesDue[0]
    const many = Array.from({ length: balancesPageSize + 3 }, (_, index) => ({
      ...one,
      personId: `person-${index}`,
    }))
    const html = renderToStaticMarkup(<BalancesTable balances={many} />)
    expect(html).toContain('class="e-pager"')
    expect(html).toContain('1 a 50 de 53')
    expect(renderToStaticMarkup(<BalancesTable balances={boardExample.balancesDue} />)).not.toContain(
      'e-pager',
    )
  })

  it('finds people by name in the calendar and in the balances, ignoring accents', () => {
    expect(matchesName('Davi Serrano', 'sérr')).toBe(true)
    expect(matchesName('Lia Fontes', '  ')).toBe(true)
    expect(matchesName('Lia Fontes', 'davi')).toBe(false)
    const html = render(boardExample, { query: 'davi' })
    expect(html).toContain('title="Davi Serrano"')
    expect(html).not.toContain('title="Lia Fontes"')
    expect(html).toContain('1 pessoa encontrada')
    expect(html).toContain('Saldos que vencem<b class="e-num">1</b>')
    expect(html).toContain('Esperando você')
    const none = render(boardExample, { query: 'zuleica' })
    expect(none).toContain('Ninguém com “zuleica” aqui.')
    expect(none).not.toContain('class="tf-cal"')
  })

  it('reads well with nobody waiting and no team minimum', () => {
    const html = render({
      ...boardExample,
      minimum: null,
      pending: [],
      balancesDue: [],
      stats: { ...boardExample.stats, pendingToDecide: 0 },
    })
    expect(html).toContain('Pedidos do time')
    expect(html).toContain('Nenhum pedido esperando.')
    expect(
      renderToStaticMarkup(
        <BoardHead
          board={{ ...boardExample, minimum: null, stats: { ...boardExample.stats, pendingToDecide: 0 } }}
        />,
      ),
    ).toContain('<b>Nenhum pedido para aprovar</b>')
    expect(renderToStaticMarkup(<BoardHead board={{ ...boardExample, minimum: null }} />)).toContain(
      ' 4 pessoas no calendário.',
    )
    expect(html).not.toContain('tf-lo')
    expect(render({ ...boardExample, people: [] })).toContain('Ninguém no time ainda.')
    expect(render({ ...boardExample, balancesDue: [] }, { view: 'balances' })).toContain(
      'Nenhum saldo vence nos próximos 90 dias.',
    )
  })
})
