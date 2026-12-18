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
  pageCodePath,
  pageState,
  previewLabel,
  refusalText,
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
    expect(statusText({ kind: 'opened', version: 2 })).toBe('Versão 2 na prévia')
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

  it('names what the preview shows and why a package was refused', () => {
    expect(previewLabel(false, 3)).toBe('Versão 3')
    expect(previewLabel(true, 3)).toBe('Alterações sem salvar')
    expect(previewLabel(false, null)).toBe('Modelo inicial')
    expect(refusalText({ reason: 'missing_index', files: [] })).toBe('Falta o index.html na raiz do pacote.')
    expect(refusalText({ reason: 'encoding', files: ['index.html', 'styles.css'] })).toBe(
      'Salve estes arquivos em UTF-8: index.html, styles.css',
    )
  })
})

describe('pages editor', () => {
  it('puts the preview first, with the zip upload as a button in the header and the code tucked away', () => {
    const html = render()
    expect(html).toContain('<h1>Carreiras</h1>')
    expect(html).toContain('href="/settings/public-page"')
    expect(html).toContain('</a> · Código das páginas')
    expect(html).toContain('Públicas')
    expect(html).toContain('Mensagens')
    expect(html).toMatch(
      /aria-current="page"[^>]*href="\/settings\/public-page\/code\/careers"|href="\/settings\/public-page\/code\/careers"[^>]*aria-current="page"/,
    )
    expect(html).toContain('Publicada · versão 2')
    expect(html).not.toContain('Nova versão')
    expect(html).not.toMatch(/class="e-drop[ "]/)
    const header = html.slice(html.indexOf('<header'), html.indexOf('</header>'))
    expect(header).toMatch(/<button[^>]*aria-describedby="[^"]+"[^>]*>.*Enviar \.zip<\/button>/)
    expect(header).toContain('accept=".zip,application/zip,application/x-zip-compressed"')
    expect(header).toContain('Um .zip de até 400 KB, com index.html e styles.css')
    expect(header).toContain('aria-label="Formato do pacote .zip"')
    expect(header).toContain('Envie um .zip de até 400 KB com o index.html e o styles.css na raiz.')
    expect(header).toContain('<span class="e-help">')
    expect(header).toMatch(/<button[^>]*>Publicar<\/button>/)
    expect(html.indexOf('class="pg-side"')).toBeLessThan(html.indexOf('class="pg-preview"'))
    expect(html).toMatch(/aria-expanded="false"[^>]*>.*Ajuste rápido no código/)
    expect(html).not.toContain('aria-label="HTML do modelo"')
    expect(html).not.toContain('Salvar versão')
    expect(html).toContain('<div class="pg-body">')
    expect(html).toContain(`sandbox="${frameSandbox}"`)
    expect(html).toContain('title="Prévia de Carreiras"')
    expect(html).toContain('/careers</span>')
    expect(html).toContain('<span class="pg-preview-version">Versão 3</span>')
  })

  it('keeps the code as a quick fix that saves a version only after a change', () => {
    const html = render({ editing: true })
    expect(html).toMatch(/aria-expanded="true"[^>]*>.*Ajuste rápido no código/)
    expect(html).toContain('<div class="pg-body editing">')
    expect(html.indexOf('class="pg-editor"')).toBeLessThan(html.indexOf('class="pg-preview"'))
    expect(html).toContain('aria-label="HTML do modelo"')
    expect(html).toContain('&lt;h1&gt;{{headline}}&lt;/h1&gt;')
    expect(html).toContain('Tudo salvo')
    expect(html).not.toContain('>Salvar versão<')
    const fresh = render(
      { source: pageTemplates.offer.starter, base: null, baseVersion: null, editing: true },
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

  it('lists the versions with author, date, the published one and the one in the preview', () => {
    const html = render()
    expect(html).toContain('<span class="pg-version-name">Versão 3</span>')
    expect(html).toContain('<span class="pg-version-meta">Pessoa · 15\u00a0de\u00a0dez</span>')
    expect(html).toContain('<span class="pg-version-meta">alguém do time · 14\u00a0de\u00a0dez</span>')
    expect(html).toContain('<span class="e-chip">publicada</span>')
    expect(html).toContain('<li class="pg-version on">')
    expect(html).toContain('<span class="e-chip e-chip-line">na prévia</span>')
    expect(html.match(/>Ver<\/button>/g)).toHaveLength(1)
  })

  it('reports the version a zip created, what stayed out and what the cleanup took', () => {
    const html = render({
      upload: {
        kind: 'done',
        version: 4,
        files: { used: ['index.html', 'styles.css'], ignored: ['logo.png'] },
        removed: ['script'],
      },
    })
    expect(html).toContain('Versão 4 criada a partir do .zip. Confira a prévia e publique.')
    expect(html).toContain('Ficaram de fora, porque a página usa só o index.html e o styles.css: logo.png')
    expect(html).toContain('A Colmeia tirou da página:')
    expect(html).toContain('<li>scripts</li>')
  })

  it('says why a zip was refused, naming the files', () => {
    const refused = render({ upload: { kind: 'refused', reason: 'file_too_large', files: ['styles.css'] } })
    expect(refused).toContain(
      'role="alert">Estes arquivos passam do limite de 200 mil caracteres no index.html ou de 100 mil no styles.css: styles.css</p>',
    )
    expect(render({ upload: { kind: 'failed' } })).toContain(
      'role="alert">Não deu certo enviar o pacote. Tente de novo.</p>',
    )
  })

  it('shows the sample data and the phone preview', () => {
    const html = render({ tab: 'data', device: 'mobile', editing: true })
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
      editing: true,
      base: { html: '<h1></h1>', css: '' },
      cleaned: { ...cleaned, result: { ...cleaned.result, removed: [...cleaned.result.removed] } },
    })
    expect(html).toContain('Ao salvar, a Colmeia tira do modelo:')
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
  it('lives inside the public page settings, not in the menu', () => {
    expect(canEditPages(fixtureSession)).toBe(true)
    expect(canEditPages({ ...fixtureSession, roles: ['employee', 'payroll'] })).toBe(false)
    expect(feature.nav ?? []).toEqual([])
    expect(feature.routes.map((route) => route.path)).toEqual([
      'pages',
      'pages/:page',
      'settings/public-page/code',
      'settings/public-page/code/:page',
    ])
    expect(pageCodePath('offer')).toBe('/settings/public-page/code/offer')
  })

  it('opens the editor route while it loads', () => {
    expect(renderSignedIn('/settings/public-page/code/careers', fixtureSession, [feature])).toContain(
      'role="status"',
    )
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
