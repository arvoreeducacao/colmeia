import type { ComponentProps } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { fixtureSession } from '../../session/fixture-session.js'
import { buildNav, navItems } from '../../shell/nav.js'
import { exampleOwnLinks } from '../quick-links/example.js'
import { examplePeopleRequests } from './example.js'
import { feature, showsBenefits, showsRequests } from './feature.js'
import { PeopleRequestsView } from './people-requests-page.js'

const data = examplePeopleRequests()
const page = (props: ComponentProps<typeof PeopleRequestsView>) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <PeopleRequestsView {...props} />
    </MemoryRouter>,
  )
const render = (requests = data.requests) => page({ data: { ...data, requests } })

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

  it('puts the benefits of the contract above the requests', () => {
    const html = page({ data, links: exampleOwnLinks() })
    expect(html).toContain('Os seus benefícios')
    expect(html).toContain('para quem é CLT')
    expect(html).toContain('href="https://docs.example.com/clt"')
    expect(html).not.toContain('Foto e assinatura de e-mail')
    expect(html.indexOf('Os seus benefícios')).toBeLessThan(html.indexOf('Esperam a sua resposta'))
  })

  it('shows the benefits even when the board is off', () => {
    const off = { board: null, requests: [] }
    const html = page({ data: off, links: exampleOwnLinks() })
    expect(html).toContain('Árvore para Minha Família')
    expect(html).not.toContain('Fazer um pedido')
    expect(html).not.toContain('href="/me/exit"')
    expect(page({ data: off, links: exampleOwnLinks(), exit: true })).toContain('href="/me/exit"')
    expect(showsBenefits({ status: 'ready', data: exampleOwnLinks() })).toBe(true)
    expect(showsBenefits({ status: 'ready', data: { contract: null, links: [] } })).toBe(false)
  })
})
