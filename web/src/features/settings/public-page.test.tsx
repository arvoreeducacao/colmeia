import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { PagesCodeSection } from '../careers/pages-section.js'
import { brandProblems, draftOf, inputOf, normalizeHex, previewOf, sameDraft } from './brand-form.js'
import { feature } from './feature.js'
import { PublicPageBody, PublicPagePreview } from './public-page.js'
import { type BrandView, exampleBrand, saveBrand } from './theme-api.js'

const sample = (): BrandView => ({
  theme: {
    name: 'Acme',
    logo: { light: null, dark: null },
    mark: null,
    primary: '#5CDDCF',
    accent: '#FFD23F',
    onPrimary: null,
    neutral: 'cool',
    font: 'figtree',
    displayFont: 'fraunces',
    radius: 'soft',
  },
  stored: true,
  contrast: { primaryOnSurface: 1.6, actionText: '#357F77', adjusted: true },
})

const render = (node: React.ReactNode) => renderToStaticMarkup(<MemoryRouter>{node}</MemoryRouter>)

function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? filesUnder(path) : [path]
  })
}

describe('public page form', () => {
  it('accepts colours with or without the hash and in any case', () => {
    expect(normalizeHex('5cddcf')).toBe('#5CDDCF')
    expect(normalizeHex(' #26326b ')).toBe('#26326B')
    expect(normalizeHex('#FFF')).toBeNull()
    expect(normalizeHex('teal')).toBeNull()
  })

  it('asks for a name and a primary colour and leaves the accent optional', () => {
    const draft = draftOf(sample().theme)
    expect(brandProblems(draft)).toEqual({})
    expect(brandProblems({ ...draft, name: ' ', primary: '' })).toEqual({
      name: 'required',
      primary: 'required',
    })
    expect(brandProblems({ ...draft, primary: '#12', accent: 'x' })).toEqual({
      primary: 'hex',
      accent: 'hex',
    })
    expect(inputOf({ ...draft, accent: '' })?.accent).toBeNull()
    expect(inputOf({ ...draft, primary: 'nope' })).toBeNull()
  })

  it('sends what the server expects', () => {
    const input = inputOf({ ...draftOf(sample().theme), name: ' Acme ', primary: '26326b' })
    expect(input).toEqual({
      name: 'Acme',
      primary: '#26326B',
      accent: '#FFD23F',
      onPrimary: null,
      neutral: 'cool',
      font: 'figtree',
      displayFont: 'fraunces',
      radius: 'soft',
    })
    const draft = draftOf(sample().theme)
    expect(sameDraft(draft, { ...draft, primary: '5cddcf' })).toBe(true)
    expect(sameDraft(draft, { ...draft, radius: 'round' })).toBe(false)
  })

  it('darkens a light primary for text with the same rule as the public pages', () => {
    const light = previewOf(draftOf(sample().theme), sample().theme)
    expect(light.adjusted).toBe(true)
    expect(light.actionText).toBe('#357F77')
    const dark = previewOf({ ...draftOf(sample().theme), primary: '#26326B' }, sample().theme)
    expect(dark.adjusted).toBe(false)
    expect(dark.actionText).toBe('#26326B')
  })

  it('scopes the brand colours to the preview under their own names', () => {
    const { style } = previewOf(draftOf(sample().theme), sample().theme)
    const names = Object.keys(style)
    expect(names.every((name) => name.startsWith('--pv-'))).toBe(true)
    expect(style).toMatchObject({ '--pv-action': '#5CDDCF', '--pv-accent': '#FFD23F' })
  })
})

describe('public page screen', () => {
  it('opens under settings with its own tab', () => {
    expect(feature.routes.map((route) => route.path)).toContain('settings/public-page')
  })

  it('keeps the button text colour the brand sets, and says when it falls back', () => {
    const draft = draftOf(sample().theme)
    expect(inputOf({ ...draft, onPrimary: '053b4b' })?.onPrimary).toBe('#053B4B')
    expect(inputOf(draft)?.onPrimary).toBeNull()
    expect(brandProblems({ ...draft, onPrimary: 'blue' })).toEqual({ onPrimary: 'hex' })
    const kept = previewOf({ ...draft, onPrimary: '#053B4B' }, sample().theme)
    expect(kept).toMatchObject({ onAction: '#053B4B', onPrimaryIgnored: false })
    const ignored = previewOf({ ...draft, onPrimary: '#5CDDCF' }, sample().theme)
    expect(ignored.onPrimaryIgnored).toBe(true)
    const view = sample()
    view.theme.onPrimary = '#5CDDCF'
    expect(render(<PublicPageBody view={view} canEdit />)).toContain(
      'Esse tom não dá leitura no botão, então a Colmeia usa ',
    )
    view.theme.onPrimary = '#053B4B'
    const html = render(<PublicPageBody view={view} canEdit />)
    expect(html).not.toContain('Vazio, a Colmeia')
    expect(html).not.toContain('Esse tom não dá leitura')
  })

  it('shows the fields, the contrast notice and only the public pages in the preview', () => {
    const html = render(<PublicPageBody view={sample()} canEdit />)
    expect(html).toContain('Como a sua empresa aparece para quem se candidata e para quem está entrando.')
    expect(html).toContain('Nome da organização')
    expect(html).toContain('Cor principal')
    expect(html).toContain('opcional')
    expect(html).toContain('Para dar leitura, links e textos usam um tom mais escuro: ')
    expect(html).toMatch(/pp-colour-value.*#357F77/)
    expect(html).toContain('Texto dos botões')
    expect(html).toContain('Vazio, a Colmeia usa o tom que dá leitura no botão: ')
    expect(html).toContain('Tom dos cinzas')
    expect(html).toContain('Letra dos títulos')
    expect(html).toContain('Cantos')
    expect(html).toContain('Página da vaga')
    expect(html).toContain('Documentos no celular')
    expect(html).toContain('Tudo salvo')
    expect(html).not.toContain('Descartar mudanças')
    expect(html).not.toMatch(/por dentro|interface|aplicativo/i)
  })

  it('previews the careers page in place of the job page on request', () => {
    const view = sample()
    const html = render(
      <PublicPagePreview draft={draftOf(view.theme)} brand={view.theme} initialPage="careers" />,
    )
    expect(html).toContain('Trabalhe com a gente')
    expect(html).toContain('Vagas abertas na Acme.')
    expect(html).toContain('Documentos no celular')
    expect(html).not.toContain('Quero me candidatar')
  })

  it('hides the notice when the primary already reads on white', () => {
    const view = sample()
    view.theme.primary = '#26326B'
    const html = render(<PublicPageBody view={view} canEdit />)
    expect(html).not.toContain('um tom mais escuro')
  })

  it('locks the form for people outside the people team', () => {
    const html = render(<PublicPageBody view={sample()} canEdit={false} />)
    expect(html).toContain('Só o time de Gente muda a página pública.')
    expect(html).not.toContain('>Salvar<')
  })

  it('lets images be sent before the first save, with light empty boxes', () => {
    const html = render(<PublicPageBody view={{ ...exampleBrand() }} canEdit />)
    expect(html).not.toContain('Salve a marca')
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*aria-label="Enviar/)
    expect(html).not.toContain('is-dark')
    expect(html.match(/class="pp-thumb"/g)).toHaveLength(3)
    expect(html).toContain('Página pública</h2>')
    expect(html).not.toContain('e-model-eyebrow')
  })

  it('ends with the advanced section to edit the page code, collapsed, only for editors', () => {
    const html = render(<PublicPageBody view={sample()} canEdit />)
    expect(html).toContain('Avançado')
    expect(html).toMatch(/aria-expanded="false"[^>]*>.*Editar o código das páginas/)
    expect(html).not.toContain('href="/settings/public-page/code/offer"')
    const open = render(<PagesCodeSection initiallyOpen />)
    for (const name of ['Carreiras', 'Vaga', 'Devolutiva', 'Proposta', 'Convite'])
      expect(open).toContain(name)
    expect(open).toContain('href="/settings/public-page/code/offer"')
    expect(render(<PublicPageBody view={sample()} canEdit={false} />)).not.toContain(
      'Editar o código das páginas',
    )
  })

  it('shows the saved logo with a way to remove it', () => {
    const view = sample()
    view.theme.logo.light = '/public/theme/images/logo_light?v=1'
    const html = render(<PublicPagePreview draft={draftOf(view.theme)} brand={view.theme} />)
    expect(html).toContain('src="/public/theme/images/logo_light?v=1"')
    const body = render(<PublicPageBody view={view} canEdit />)
    expect(body).toContain('Remover')
  })

  it('saves through the theme api', async () => {
    let seen: { url: string; init: RequestInit | undefined } | null = null
    const fetcher = (async (url: string, init?: RequestInit) => {
      seen = { url, init }
      return new Response(JSON.stringify(sample()), { headers: { 'content-type': 'application/json' } })
    }) as unknown as typeof fetch
    const input = inputOf(draftOf(sample().theme))
    if (!input) throw new Error('invalid sample')
    const view = await saveBrand(input, fetcher)
    expect(view.theme.primary).toBe('#5CDDCF')
    expect(seen).toMatchObject({ url: '/api/theme', init: { method: 'PUT' } })
  })
})

describe('the app keeps the Cera', () => {
  it('never reads the public brand tokens in any stylesheet', () => {
    const root = join(import.meta.dirname, '../..')
    const sheets = filesUnder(root).filter((path) => path.endsWith('.css'))
    expect(sheets.length).toBeGreaterThan(5)
    const publicPages = join(root, 'features/careers/careers.css')
    for (const sheet of sheets.filter((path) => path !== publicPages))
      expect(readFileSync(sheet, 'utf8')).not.toContain('var(--brand-')
  })

  it('lets only the public careers pages wear the brand, and only when the server sent it', () => {
    const root = join(import.meta.dirname, '../..')
    const sheet = readFileSync(join(root, 'features/careers/careers.css'), 'utf8')
    const branded = sheet.slice(sheet.indexOf(':root:has(#org-theme) .cp {'))
    const before = sheet.slice(0, sheet.indexOf(':root:has(#org-theme) .cp {'))
    expect(branded).toContain('var(--brand-action)')
    expect(before).not.toContain('var(--brand-')
  })
})
