import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { examplePage, exampleOpening, type PublicOpening } from './careers-client.js'
import { mountStructuredData, PublicOpeningView } from './public-opening-page.js'

const page = examplePage()
const sdr = exampleOpening('sdr-junior') as PublicOpening

const render = (data: PublicOpening = sdr) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <PublicOpeningView data={data} page={page} />
    </MemoryRouter>,
  )

describe('public opening page', () => {
  it('shows the opening with team, place, contract and pay', () => {
    const html = render()
    expect(html).toContain('<p class="cp-eyebrow">Novos Negócios</p>')
    expect(html).toContain('<h1 id="cp-opening-title" class="cp-opening-title">SDR Júnior</h1>')
    expect(html).toContain('Híbrido · Rio de Janeiro')
    expect(html).toContain('CLT')
    expect(html).toContain('R$ 2.000 + comissão')
    expect(html).toContain('Você abre conversas com escolas e marca a primeira reunião do time comercial.')
  })

  it('lists what the person will do and what the team looks for', () => {
    const html = render()
    expect(html).toContain('O que você vai fazer')
    expect(html).toContain('<li>Fazer de 40 a 60 ligações por dia</li>')
    expect(html).toContain('O que procuramos')
    expect(html).toContain('<li>Escrever bem no WhatsApp</li>')
    expect(html).not.toContain('class="cp-requirement')
  })

  it('links back to the other openings and to the talent pool', () => {
    const html = render()
    expect(html).toMatch(/<a class="cp-top-link" href="\/careers"[^>]*>Outras vagas · 4<\/a>/)
    expect(html).toContain('Candidate-se')
    expect(html).toMatch(/href="\/careers\/sdr-junior\/apply"[^>]*>Candidatar-se<\/a>/)
    expect(html).toContain('href="https://example.com/talent-pool"')
  })

  it('puts job posting data in the page head for search engines and removes it on leave', () => {
    const appended: { type: string; textContent: string | null; removed: boolean }[] = []
    const host = {
      createElement: () => {
        const node = { type: '', textContent: null as string | null, removed: false, remove: () => {} }
        node.remove = () => {
          node.removed = true
        }
        return node
      },
      head: { append: (node: (typeof appended)[number]) => appended.push(node) },
    } as unknown as Pick<Document, 'createElement' | 'head'>
    const unmount = mountStructuredData(host, { ...sdr.structuredData, title: '</script><b>x</b>' })
    expect(appended).toHaveLength(1)
    expect(appended[0]?.type).toBe('application/ld+json')
    expect(JSON.parse(appended[0]?.textContent ?? '')).toMatchObject({
      '@type': 'JobPosting',
      title: '</script><b>x</b>',
    })
    unmount()
    expect(appended[0]?.removed).toBe(true)
  })

  it('leaves out empty sections and unknown pay', () => {
    const html = render({
      ...sdr,
      opening: { ...sdr.opening, responsibilities: [], requirements: [], contract: null, pay: null },
    })
    expect(html).not.toContain('O que você vai fazer')
    expect(html).not.toContain('O que procuramos')
    expect(html).not.toContain('CLT')
    expect(html).toContain('Faixa a combinar')
  })
})
