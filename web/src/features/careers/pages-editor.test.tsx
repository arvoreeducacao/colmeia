import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { PageKey } from '../../../../src/careers/pages/types.js'
import { renderSignedIn } from '../../app/test-render.js'
import { fixtureSession } from '../../session/fixture-session.js'
import { canEditPages, feature } from './feature.js'
import { CustomPublicPage, frameSandbox } from './page-frame.js'
import { pageTemplates } from './page-templates.js'
import { createExamplePagesClient, type PageDetail, type PagesList } from './pages-client.js'
import {
  type EditorInitial,
  PageEditor,
  pageAddress,
  pageState,
  sameSource,
  sampleFields,
  statusText,
} from './pages-editor.js'

const pages = (persistent = true): PagesList => ({
  persistent,
  pages: (['careers', 'opening', 'feedback', 'offer', 'invite'] as const).map((page) => ({
    page,
    kind: page === 'careers' || page === 'opening' ? 'public' : 'message',
    publishedVersion: page === 'careers' ? 2 : null,
    publishedAt: null,
    latestVersion: page === 'careers' ? 3 : page === 'opening' ? 1 : null,
    updatedAt: null,
  })),
})

const detail: PageDetail = {
  page: 'careers',
  kind: 'public',
  persistent: true,
  publishedVersion: 2,
  versions: [
    {
      number: 3,
      createdAt: '2026-12-15T12:00:00.000Z',
      createdBy: { id: 'p1', name: 'Pessoa' },
      published: false,
    },
    {
      number: 2,
      createdAt: '2026-12-14T12:00:00.000Z',
      createdBy: { id: 'p2', name: null },
      published: true,
    },
  ],
}

const source = { html: '<h1>{{headline}}</h1>', css: 'h1{}' }

const render = (
  initial: Partial<EditorInitial> = {},
  options: { page?: PageKey; list?: PagesList; example?: boolean } = {},
) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <PageEditor
        page={options.page ?? 'careers'}
        pages={options.list ?? pages()}
        detail={detail}
        initial={{ source, base: source, baseVersion: 3, ...initial }}
        example={options.example ?? false}
        client={createExamplePagesClient()}
        onChanged={() => {}}
      />
    </MemoryRouter>,
  )

describe('pages editor helpers', () => {
  it('describes the state of each page in the list', () => {
    const [careers, opening, feedback] = pages().pages
    expect(careers && pageState(careers)).toBe('Publicada · versão 2')
    expect(opening && pageState(opening)).toBe('Versão 1, sem publicar')
    expect(feedback && pageState(feedback)).toBe('Ainda não publicada')
  })

  it('names where a page shows up', () => {
    expect(pageAddress('careers')).toBe('/careers')
    expect(pageAddress('opening')).toMatch(/^\/careers\//)
    expect(pageAddress('invite')).toBe('E-mail')
  })

  it('writes the status line and compares sources', () => {
    expect(statusText(null)).toBeNull()
    expect(statusText({ kind: 'starter' })).toBe('Modelo inicial, ainda não salvo')
    expect(statusText({ kind: 'saved', version: 4 })).toBe('Versão 4 salva')
    expect(statusText({ kind: 'publishedNow', version: 4 })).toBe('Versão 4 publicada')
    expect(sameSource(source, { ...source })).toBe(true)
    expect(sameSource(source, { ...source, css: '' })).toBe(false)
    expect(sameSource(null, source)).toBe(false)
  })

  it('lists the sample fields with lists summarized', () => {
    const fields = sampleFields('careers')
    expect(fields.find((field) => field.name === 'openings')?.value).toBe('lista com 2 itens')
    expect(fields.find((field) => field.name === 'subheadline')?.value).toBe('—')
    expect(fields.find((field) => field.name === 'company')?.value).toBe('Colmeia Exemplo')
  })
})

describe('pages editor', () => {
  it('shows the pages by group, the code and a sandboxed preview', () => {
    const html = render()
    expect(html).toContain('<h1>Carreiras</h1>')
    expect(html).toContain('Páginas · Página pública')
    expect(html).toContain('Públicas')
    expect(html).toContain('Mensagens')
    expect(html).toMatch(
      /aria-current="page"[^>]*href="\/pages\/careers"|href="\/pages\/careers"[^>]*aria-current="page"/,
    )
    expect(html).toContain('Publicada · versão 2')
    expect(html).toContain('aria-label="HTML do modelo"')
    expect(html).toContain('&lt;h1&gt;{{headline}}&lt;/h1&gt;')
    expect(html).toContain(`sandbox="${frameSandbox}"`)
    expect(html).toContain('title="Prévia de Carreiras"')
    expect(html).toContain('/careers</span>')
  })

  it('disables saving without changes and shows the starter status for a new page', () => {
    expect(render()).toMatch(/<button[^>]*disabled=""[^>]*>Salvar versão<\/button>/)
    const fresh = render(
      { source: pageTemplates.offer.starter, base: null, baseVersion: null },
      { page: 'offer' },
    )
    expect(fresh).toContain('Modelo inicial, ainda não salvo')
    expect(fresh).toContain('<h1>Proposta</h1>')
    expect(fresh).toContain('E-mail</span>')
    expect(fresh).not.toMatch(/<button[^>]*disabled=""[^>]*>Salvar versão<\/button>/)
  })

  it('asks before publishing, naming the version and where it shows up', () => {
    expect(render({ confirming: true })).toContain(
      'Publicar a versão 3? Quem abrir /careers passa a ver esta versão.',
    )
    expect(render({ confirming: true, base: null, baseVersion: null })).toContain('Publicar a versão 4?')
    expect(render({ confirming: true }, { page: 'feedback' })).toContain(
      'Publicar a versão 3? As próximas mensagens usam esta versão.',
    )
  })

  it('lists the versions with author, date and the published one', () => {
    const html = render({ showVersions: true })
    expect(html).toContain('versão 3 · Pessoa · 15 de dez')
    expect(html).toContain('versão 2 · alguém do time · 14 de dez')
    expect(html).toContain('<span class="e-chip">publicada</span>')
  })

  it('shows the sample data and the phone preview', () => {
    const html = render({ tab: 'data', device: 'mobile' })
    expect(html).toContain('<code>{{openings}}</code>')
    expect(html).toContain('lista com 2 itens')
    expect(html).toContain('class="pg-stage mobile"')
    expect(html).toContain('aria-pressed="true" aria-label="Celular"')
  })

  it('tells what the cleanup removes and when the template is broken', () => {
    const cleaned = {
      input: source,
      result: { html: '<h1></h1>', css: '', removed: ['script', 'event_handler'] as const },
    }
    const html = render({
      cleaned: { ...cleaned, result: { ...cleaned.result, removed: [...cleaned.result.removed] } },
    })
    expect(html).toContain('Ao salvar, o Enxame tira do modelo:')
    expect(html).toContain('<li>scripts</li>')
    expect(html).toContain('<li>ações de clique e de carregamento</li>')
    const broken = render({ syntaxError: true, source: { html: '{{#openings}}', css: '' } })
    expect(broken).toContain('O modelo tem um erro de marcação')
    expect(broken).toMatch(/<button[^>]*disabled=""[^>]*>Publicar<\/button>/)
  })

  it('warns when versions live only in memory, except with example data', () => {
    expect(render({}, { list: pages(false) })).toContain('Um deploy apaga o que foi salvo.')
    expect(render({}, { list: pages(false), example: true })).not.toContain('Um deploy apaga')
    expect(render({}, { list: pages(false), example: true })).toContain('dados de exemplo')
  })

  it('shows an error after a failed save', () => {
    expect(render({ failure: 'Não deu certo salvar.' })).toContain('role="alert">Não deu certo salvar.</p>')
  })
})

describe('pages route and public frame', () => {
  it('is in the menu only for the people team', () => {
    expect(canEditPages(fixtureSession)).toBe(true)
    expect(canEditPages({ ...fixtureSession, roles: ['employee', 'payroll'] })).toBe(false)
    expect(feature.nav?.find((item) => item.slot === 'pages')?.to).toBe('/pages')
  })

  it('opens the editor route while it loads', () => {
    expect(renderSignedIn('/pages/careers', fixtureSession, [feature])).toContain('role="status"')
  })

  it('renders a published public page in a frame without scripts', () => {
    const html = renderToStaticMarkup(<CustomPublicPage document="<p>oi</p>" title="Vagas" />)
    expect(html).toContain('class="cp-custom-frame"')
    expect(html).toContain('sandbox="allow-top-navigation-by-user-activation"')
    expect(html).toContain('referrerPolicy="no-referrer"')
    expect(html).toContain('srcDoc="&lt;p&gt;oi&lt;/p&gt;"')
    expect(frameSandbox).not.toContain('allow-scripts')
  })
})
