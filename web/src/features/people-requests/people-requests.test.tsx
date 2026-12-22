import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { fixtureSession } from '../../session/fixture-session.js'
import { buildNav, navItems } from '../../shell/nav.js'
import { examplePeopleRequests } from './example.js'
import { feature, showsRequests } from './feature.js'
import { PeopleRequestsView } from './people-requests-page.js'

const data = examplePeopleRequests()
const render = (requests = data.requests) =>
  renderToStaticMarkup(<PeopleRequestsView data={{ ...data, requests }} />)

describe('requests to the people team', () => {
  it('puts first what waits on the person, with the link of each request', () => {
    const html = render()
    expect(html).toContain('3 pedidos em aberto')
    expect(html).toContain(', 1 espera a sua resposta.')
    expect(html.indexOf('Esperam a sua resposta')).toBeLessThan(html.indexOf('Com o time de Gente'))
    expect(html).toContain('href="https://requests.example.com/r/GEN-12"')
    expect(html).toContain('GEN-14 · pedido em 21/dez')
    expect(html).toContain('Em análise')
    expect(html).not.toContain('Com quem pediu')
  })

  it('shows the text of the board and opens its form in another tab', () => {
    const html = render()
    expect(html).toContain('O que pedir aqui')
    expect(html).toContain('Conduta e assédio: use o canal de escuta.')
    expect(html).toMatch(
      /href="https:\/\/requests\.example\.com\/b\/gente\/new" target="_blank" rel="noreferrer noopener"/,
    )
  })

  it('closes the sentence when nothing waits on the person', () => {
    const html = render(data.requests.filter((request) => !request.waitingOnYou))
    expect(html).toContain('<b>2 pedidos em aberto</b>.')
    expect(html).not.toContain('Esperam a sua resposta')
  })

  it('offers the form when there is no open request', () => {
    const html = render([])
    expect(html).toContain('Nenhum pedido em aberto')
    expect(html).toContain('Fazer um pedido')
    expect(html).not.toContain('Com o time de Gente')
  })

  it('stays in the menu when the board does not answer and leaves when it is off', () => {
    const nav = buildNav([feature], { ...fixtureSession, roles: [] })
    expect(navItems(nav).map((item) => item.label)).toEqual(['Pedidos e benefícios'])
    expect(showsRequests({ status: 'ready', data })).toBe(true)
    expect(showsRequests({ status: 'error', error: new Error('down') })).toBe(true)
    expect(showsRequests({ status: 'ready', data: { board: null, requests: [] } })).toBe(false)
    expect(showsRequests({ status: 'loading' })).toBe(false)
  })
})
