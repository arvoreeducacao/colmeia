import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { removeQuickLink, saveQuickLink } from './api.js'
import { exampleLinks, exampleOwnLinks } from './example.js'
import { draftOf, readDraft } from './link-form.js'
import { LinksView } from './links-page.js'
import { OwnLinksGroup } from './own-links.js'

const nothing = () => undefined

describe('links at hand', () => {
  it('lists the links by place, with who sees each one', () => {
    const html = renderToStaticMarkup(<LinksView links={exampleLinks()} onAdd={nothing} onEdit={nothing} />)
    expect(html.indexOf('Em Pedidos e benefícios')).toBeLessThan(html.indexOf('Em Minha jornada'))
    expect(html).toContain('Todo mundo')
    expect(html).toContain('>PJ<')
    expect(html).toContain('Mudou em 21/dez')
    expect(html).toContain('aria-label="Editar Benefícios PJ 2026"')
  })

  it('says each place is empty before the first link', () => {
    const html = renderToStaticMarkup(<LinksView links={[]} onAdd={nothing} onEdit={nothing} />)
    expect(html.match(/Nenhum link aqui ainda/g)).toHaveLength(2)
  })

  it('names the contract of each link when the contract of the person is unknown', () => {
    const own = { contract: null, links: exampleLinks() }
    const html = renderToStaticMarkup(<OwnLinksGroup own={own} place="benefits" />)
    expect(html).toContain('Para quem é CLT')
    expect(html).toContain('Para quem é PJ')
    expect(html).not.toContain('class="ql-for"')
    expect(renderToStaticMarkup(<OwnLinksGroup own={exampleOwnLinks()} place="benefits" />)).not.toContain(
      'Para quem é CLT',
    )
  })

  it('asks for a name and a complete https address', () => {
    const draft = draftOf(null)
    expect(readDraft(draft)).toMatchObject({
      problems: { title: expect.any(String), url: expect.any(String) },
    })
    expect(readDraft({ ...draft, title: 'Guia', url: 'http://docs.example.com' })).toEqual({
      problems: { url: expect.any(String) },
    })
    expect(readDraft({ ...draft, title: ' Guia ', url: ' https://docs.example.com/a ' })).toEqual({
      input: {
        place: 'benefits',
        title: 'Guia',
        note: '',
        url: 'https://docs.example.com/a',
        contracts: [],
      },
    })
  })

  it('sends a new link, a change and a removal', async () => {
    const [link] = exampleLinks()
    if (!link) throw new Error('no example')
    const fetcher = vi.fn(async () => Response.json(link))
    const { id, updatedAt, ...input } = link
    await saveQuickLink(input, undefined, fetcher as unknown as typeof fetch)
    await saveQuickLink(input, id, fetcher as unknown as typeof fetch)
    await removeQuickLink(id, fetcher as unknown as typeof fetch)
    const calls = fetcher.mock.calls as unknown as [string, RequestInit][]
    expect(calls.map(([url, init]) => `${init.method} ${url}`)).toEqual([
      'POST /api/quick-links',
      `PUT /api/quick-links/${id}`,
      `DELETE /api/quick-links/${id}`,
    ])
    expect(updatedAt).toBeTruthy()
  })
})
