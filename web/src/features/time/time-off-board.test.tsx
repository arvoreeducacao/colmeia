import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { boardExample } from './example-data.js'
import { TimeOffBoard } from './time-off-board.js'

const render = (board = boardExample) =>
  renderToStaticMarkup(<TimeOffBoard board={board} onDecided={() => {}} />)

describe('time off board', () => {
  it('shows the numbers of the window', () => {
    const html = render()
    expect(html).toContain('<b>1</b><span>férias aprovadas até 10/jan</span>')
    expect(html).toContain('<b>2</b><span>pedidos para aprovar</span>')
    expect(html).toContain('<b>3 <small class="tf-of">de 4</small></b><span>mínimo de pessoas por dia</span>')
  })

  it('draws the calendar as a table with spanning bars', () => {
    const html = render()
    expect(html).toContain('Calendário de férias e folgas de 14 de dez a 10 de jan')
    expect(html).toContain('dezembro e janeiro')
    expect(html).toContain('<th scope="row" class="tf-nm"><span class="tf-name">')
    expect(html).toContain('colSpan="10"')
    expect(html).toContain('<span class="tf-bar tf-pend" title="Pedido · 10 dias">Pedido · 10 dias</span>')
    expect(html).toContain('tf-bar tf-conf')
    expect(html).toContain(', pedido que deixa o time abaixo do mínimo')
    expect(html).toContain('<span class="tf-bar tf-ok" title="Férias · 9 dias">')
  })

  it('counts people per day and flags days below the minimum', () => {
    const html = render()
    expect(html).toContain('<th scope="row" class="tf-cov-h">Pessoas no dia</th>')
    expect(html).toContain('4 no dia</span>')
    expect(html.match(/class="tf-lo"/g)).toHaveLength(3)
    expect(html).toContain('2 no dia, abaixo do mínimo')
  })

  it('lists the pending requests with their choices and the balances due', () => {
    const html = render()
    expect(html).toContain('Esperando você')
    expect(html).toContain('21 a 30/dez · 10 dias')
    expect(html).toContain('Aprovar 4 a 10/jan')
    expect(html).toContain('Como pediu')
    expect(html).toContain('Saldos que vencem')
    expect(html).toContain('marcadas de 12/jan a 10/fev')
    expect(html).toContain('ainda sem data')
    expect(html).toContain('18 dias')
    expect(html).toContain('até 3/mar')
  })

  it('opens the balances help toward the inside of the side panel', () => {
    expect(render()).toContain(
      '<span class="e-help e-help-end"><button type="button" class="e-help-button" aria-label=',
    )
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
    expect(html).toContain('Nenhum saldo vence nos próximos 90 dias.')
    expect(html).toContain('<b>4</b><span>pessoas no calendário</span>')
    expect(html).not.toContain('tf-lo')
    expect(render({ ...boardExample, people: [] })).toContain('Ninguém no time ainda.')
  })
})
