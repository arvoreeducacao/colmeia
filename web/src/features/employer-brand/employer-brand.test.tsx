import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { brandSchema } from '../../../../src/employer-brand/model.js'
import { fixtureSession } from '../../session/fixture-session.js'
import { type Brand, changeBrand, managesEmployerBrand } from './api.js'
import { EmployerBrandView, TermsForm } from './employer-brand-page.js'
import { applyChange, exampleBrand } from './example.js'
import { evidenceOf, glassdoorLine, parseTerms, recentItems, searchLine, shortDate } from './view.js'

const now = new Date('2026-12-22T15:00:00Z')
const brand = exampleBrand()
const render = (data: Brand) => renderToStaticMarkup(<EmployerBrandView data={data} now={now} />)
const empty: Brand = {
  ...brand,
  reviews: [],
  mentions: [],
  themes: [],
  sources: {
    glassdoor: { state: 'waiting', lastReceivedAt: null },
    search: { state: 'never', lastDoneAt: null },
  },
}

describe('employer brand', () => {
  it('keeps the example in the shape the server sends', () => {
    expect(brandSchema.safeParse(brand).success).toBe(true)
  })

  it('is for the people team', () => {
    expect(managesEmployerBrand(fixtureSession)).toBe(true)
    expect(managesEmployerBrand({ ...fixtureSession, roles: ['employee'] })).toBe(false)
  })

  it('opens with the new review as the only primary action', () => {
    const html = render(brand)
    expect(html).toContain('1 avaliação nova')
    expect(html).toContain('Ler no Glassdoor')
    expect(html.match(/e-btn-primary/g)).toHaveLength(1)
    expect(html).not.toContain('Adicionar um link')
  })

  it('has no highlight once every review was read', () => {
    const first = brand.reviews[0]
    if (!first) throw new Error('example review missing')
    const html = render(applyChange(brand, { kind: 'read', id: first.id, read: true }))
    expect(html).toContain('Nenhuma avaliação nova')
    expect(html).not.toContain('Marcar como lida')
  })

  it('says what is missing before anything arrives', () => {
    const html = render(empty)
    expect(html).toContain('Nada por aqui ainda')
    expect(html).toContain('Falta ligar o alerta por e-mail na conta de empresa do Glassdoor')
    expect(html).toContain('A primeira busca ainda não rodou')
    expect(html).not.toContain('O que mais aparece')
  })

  it('lists everything by date, with undated pages last, and hides what was removed', () => {
    expect(recentItems(brand).map((item) => item.day)).toEqual([
      '2026-12-22',
      '2026-12-18',
      '2026-12-15',
      '2026-12-11',
      '2026-12-04',
      '2026-11-27',
      null,
    ])
    const first = brand.mentions[0]
    if (!first) throw new Error('example mention missing')
    const removed = applyChange(brand, { kind: 'dismiss_mention', id: first.id, dismissed: true })
    expect(recentItems(removed)).toHaveLength(6)
  })

  it('links a theme to its texts', () => {
    const theme = brand.themes[0]
    if (!theme) throw new Error('example theme missing')
    expect(evidenceOf(brand, theme)).toHaveLength(3)
    expect(render(brand)).toContain('aria-expanded="false"')
  })

  it('writes the state of each source', () => {
    expect(glassdoorLine(brand, now)).toBe('Última avaliação em 22 de dez')
    const search = (state: Brand['sources']['search']['state'], lastDoneAt: string | null): Brand => ({
      ...brand,
      sources: { ...brand.sources, search: { state, lastDoneAt } },
    })
    expect(searchLine(search('failed', null), now)).toBe('A última busca falhou')
    expect(searchLine(search('failed', '2026-12-21T10:00:00Z'), now)).toContain('A anterior foi em 21 de dez')
    expect(searchLine({ ...brand, terms: { search: [], ignore: [] } }, now)).toBe('Sem termos para buscar')
    expect(shortDate('2024-03-05', now)).toBe('5 de mar de 2024')
  })

  it('checks the terms before saving', () => {
    expect(parseTerms(' a b c \n\n a b c ')).toEqual({ terms: ['a b c'], error: null })
    expect(parseTerms('ab').error).toContain('3 letras')
    expect(parseTerms('x'.repeat(81)).error).toContain('80 letras')
    expect(parseTerms(Array.from({ length: 13 }, (_, n) => `termo ${n}`).join('\n')).error).toContain('12')
    const html = renderToStaticMarkup(
      <TermsForm terms={brand.terms} onSave={async () => true} onClose={() => {}} />,
    )
    expect(html).toContain('Procurar')
    expect(html).toContain('Ignorar quando aparecer')
  })

  it('sends each change to its route', async () => {
    const fetcher = vi.fn(async () => Response.json(brand))
    await changeBrand({ kind: 'terms', terms: brand.terms }, fetcher as unknown as typeof fetch)
    await changeBrand({ kind: 'read', id: 'a', read: false }, fetcher as unknown as typeof fetch)
    const calls = fetcher.mock.calls as unknown as [string, RequestInit][]
    expect(calls.map(([url, init]) => [init.method, url, init.body])).toEqual([
      ['PUT', '/api/employer-brand/terms', JSON.stringify(brand.terms)],
      ['POST', '/api/employer-brand/reviews/a/read', '{"read":false}'],
    ])
  })
})
