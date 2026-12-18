import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { CareersPage } from '../../../../src/careers/types.js'
import { renderSignedIn, renderSignedOut } from '../../app/test-render.js'
import { fixtureSession } from '../../session/fixture-session.js'
import { examplePage } from './careers-client.js'
import { PublicFrame } from './careers-context.js'
import { CareersLoading, CareersView, readFilters, writeFilters } from './careers-page.js'
import { feature } from './feature.js'
import { type OpeningFilters, placeLabel, placeOptions, teamOptions } from './format.js'

const page = examplePage()
const none: OpeningFilters = { query: '', team: null, place: null }

const render = (data: CareersPage = page, filters: OpeningFilters = none, example = false) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <CareersView page={data} filters={filters} example={example} onFilters={() => {}} />
    </MemoryRouter>,
  )

describe('careers page', () => {
  it('opens for anyone, signed in or not, outside the app menu', () => {
    const signedOut = renderSignedOut('/careers', [feature])
    expect(signedOut).toContain('class="cp"')
    expect(signedOut).not.toContain('Entrar na Colmeia')
    const signedIn = renderSignedIn('/careers', fixtureSession, [feature])
    expect(signedIn).toContain('class="cp"')
    expect(signedIn).not.toContain('id="content"')
  })

  it('shows the company, the headline and the response promise', () => {
    const html = render()
    expect(html).toContain('<b>Colmeia Exemplo</b><span class="cp-tagline">trabalhe com a gente</span>')
    expect(html).toContain(
      '<h1 id="cp-headline" class="cp-headline">Construa com a gente, com IA do seu lado.</h1>',
    )
    expect(html).toContain('Toda candidatura recebe resposta em até 2 dias.')
    expect(html).toContain('href="https://example.com/talent-pool"')
    expect(html).not.toContain('dados de exemplo')
    expect(render(page, none, true)).toContain('dados de exemplo')
  })

  it('lists every opening with team, place and pay, linking to its page', () => {
    const html = render()
    expect(html.match(/class="cp-job"/g)).toHaveLength(5)
    expect(html).toMatch(/<a class="cp-job" href="\/careers\/sdr-junior"[^>]*>/)
    expect(html).toContain('<span class="cp-job-title">SDR Júnior</span>')
    expect(html).toContain('<span class="cp-job-team">Novos Negócios · 6 pessoas no time</span>')
    expect(html).toContain('<span class="cp-job-meta">Híbrido · Rio de Janeiro</span>')
    expect(html).toContain('<span class="cp-job-meta">R$ 2.000 + comissão</span>')
    expect(html).toContain('<span class="cp-job-meta">R$ 9.000 a 12.000</span>')
    expect(html).toContain('<span class="cp-job-meta">Remoto</span>')
    expect(html).toContain('role="status">5 vagas abertas</p>')
  })

  it('offers search, team and place filters built from the openings', () => {
    const html = render()
    expect(html).toContain('<search class="cp-filters" aria-label="Filtrar vagas">')
    expect(html).toContain('placeholder="Buscar vaga"')
    expect(html).toContain('<span class="e-select-value">Todos os times</span>')
    expect(teamOptions(examplePage().openings)).toContain('Novos Negócios')
    expect(placeOptions(examplePage().openings)).toEqual(expect.arrayContaining(['remote', 'São Paulo']))
    expect(placeLabel('remote')).toBe('Remoto')
  })

  it('shows only the openings that match and a way out when none do', () => {
    const design = render(page, { ...none, team: 'Design' })
    expect(design.match(/class="cp-job"/g)).toHaveLength(1)
    expect(design).toContain('role="status">1 vaga aberta</p>')
    const nothing = render(page, { ...none, query: 'astronauta' })
    expect(nothing).toContain('Nenhuma vaga com esses filtros')
    expect(nothing).toMatch(/href="\/careers"[^>]*>Ver todas as vagas<\/a>/)
  })

  it('invites to the talent pool when there is no opening', () => {
    const html = render({ ...page, openings: [] })
    expect(html).toContain('Nenhuma vaga aberta agora')
    expect(html).toContain('Deixe seu contato no banco de talentos')
    expect(html.match(/href="https:\/\/example.com\/talent-pool"/g)).toHaveLength(2)
    expect(html).not.toContain('<search')
  })

  it('does not promise a talent pool it cannot link to', () => {
    const html = render({ ...page, openings: [], content: { ...page.content, talentPoolUrl: null } })
    expect(html).toContain('Nenhuma vaga aberta agora')
    expect(html).toContain('As próximas vagas aparecem aqui assim que abrirem.')
    expect(html).not.toContain('banco de talentos')
  })

  it('shows the employer rating, the benefits and the contact', () => {
    const html = render()
    expect(html).toContain('O que dizem no Glassdoor')
    expect(html).toContain('<b class="cp-rating-value">4,3</b>')
    expect(html).toContain('de 5 · 86 avaliações')
    expect(html).toContain('“Liderança perto, muito espaço para propor. O ritmo é forte.”')
    expect(html).toContain('SDR, nov/2026')
    expect(html.match(/class="cp-benefit"/g)).toHaveLength(6)
    expect(html).toContain('href="https://example.com/contact"')
  })

  it('leaves out what the content does not have or cannot link safely', () => {
    const html = render({
      ...page,
      content: {
        ...page.content,
        employerRating: null,
        benefits: [],
        responseDays: null,
        contactUrl: 'javascript:alert(1)',
        talentPoolUrl: null,
      },
    })
    expect(html).not.toContain('Glassdoor')
    expect(html).not.toContain('Benefícios')
    expect(html).not.toContain('Toda candidatura')
    expect(html).not.toContain('javascript:')
    expect(html).not.toContain('banco de talentos</a>')
  })

  it('loads in the shape of the page: the brand, the list with its filters and the side cards', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <PublicFrame companyName={null} example={false} loading>
          <CareersLoading />
        </PublicFrame>
      </MemoryRouter>,
    )
    expect(html).toContain('<i class="sk-bone cp-brand-bone" aria-hidden="true"></i>')
    expect(html).toContain(
      '<div class="cp-wrap cp-skeleton" role="status" aria-live="polite" aria-busy="true">',
    )
    expect(html).toContain('<span class="e-visually-hidden">Carregando</span>')
    expect(html).toContain('<div class="cp-filters"><i class="sk-input cp-search"></i>')
    expect(html.match(/<div class="cp-job">/g)).toHaveLength(5)
    expect(html.match(/class="sk-input cp-card-bone /g)).toHaveLength(3)
  })

  it('keeps the brand empty, without a bone, when the page fails to load', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <PublicFrame companyName={null} example={false}>
          <p>falhou</p>
        </PublicFrame>
      </MemoryRouter>,
    )
    expect(html).not.toContain('cp-brand-bone')
  })

  it('keeps the filters in the address', () => {
    const filters = { query: 'sdr', team: 'Novos Negócios', place: 'remote' }
    expect(readFilters(writeFilters(filters))).toEqual(filters)
    expect(writeFilters(none).toString()).toBe('')
    expect(readFilters(new URLSearchParams('team=&where='))).toEqual(none)
  })

  it('shows the saved logo in place of the company name on the public pages', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <PublicFrame
          companyName="Example Co"
          example={false}
          brand={{
            name: 'Example Co',
            logo: { light: '/public/theme/images/logo_light?v=1', dark: null },
            mark: null,
          }}
        >
          <p>body</p>
        </PublicFrame>
      </MemoryRouter>,
    )
    expect(html).toContain(
      '<img class="cp-logo" src="/public/theme/images/logo_light?v=1" alt="Example Co"/>',
    )
    expect(html).not.toContain('<b>Example Co</b>')
  })

  it('keeps the company name when no logo is saved', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <PublicFrame companyName="Example Co" example={false} brand={null}>
          <p>body</p>
        </PublicFrame>
      </MemoryRouter>,
    )
    expect(html).toContain('<b>Example Co</b>')
    expect(html).not.toContain('cp-logo')
  })
})
