import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { renderSignedIn } from '../../app/test-render.js'
import { fixtureSession } from '../../session/fixture-session.js'
import { buildExampleData, exampleIds } from './api/example-data.js'
import type { GuidanceEntry } from './api/schemas.js'
import { feature } from './feature.js'
import {
  CompanyGuidanceView,
  canWriteGuidance,
  lastChangeLine,
  OpeningGuidanceLoading,
  OpeningGuidanceView,
} from './guidance.js'

const now = new Date(2026, 11, 15, 15, 0)
const { company, openings } = buildExampleData(now).guidance
const opening = openings[exampleIds.sdrOpening] ?? null
const save = async (): Promise<GuidanceEntry> => null

const renderCompany = (entry: GuidanceEntry, canWrite: boolean) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <CompanyGuidanceView entry={entry} canWrite={canWrite} now={now} onSave={save} />
    </MemoryRouter>,
  )

const renderOpening = (props: { company: GuidanceEntry; opening: GuidanceEntry; canWrite: boolean }) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <OpeningGuidanceView {...props} now={now} onSave={save} />
    </MemoryRouter>,
  )

describe('guidance helpers', () => {
  it('lets only the people team and admins write', () => {
    expect(canWriteGuidance(['employee', 'people_team'])).toBe(true)
    expect(canWriteGuidance(['admin'])).toBe(true)
    expect(canWriteGuidance(['employee', 'manager'])).toBe(false)
  })

  it('names who changed the guidance and when', () => {
    const entry = {
      body: 'x',
      updatedBy: { id: exampleIds.sdrOpening, name: 'Joana Ribeiro' },
      updatedAt: now.toISOString(),
    }
    expect(lastChangeLine(entry, now)).toBe('Joana Ribeiro, agora')
    expect(lastChangeLine({ ...entry, updatedBy: null }, now)).toBe('mudou agora')
  })
})

describe('company guidance', () => {
  it('gives the people team an editor with the saved text', () => {
    const html = renderCompany(company, true)
    expect(html).toContain('<h2 id=')
    expect(html).toContain('Orientação de diversidade')
    expect(html).toMatch(/<label[^>]*>Texto da orientação<\/label><textarea[^>]*maxLength="4000"/)
    expect(html).toContain('Leia a trajetória pelo que a pessoa fez')
    expect(html).toContain('Joana Ribeiro, 3/dez')
    expect(html).not.toContain('Salvar')
    expect(html).toContain('nunca soma nem tira ponto')
  })

  it('shows the text without an editor to everyone else', () => {
    const html = renderCompany(company, false)
    expect(html).not.toContain('<textarea')
    expect(html).toContain('<p class="rc-guidance-body">Leia a trajetória')
    expect(html).toContain('Só o time de Gente muda este texto.')
  })

  it('gives writers only the field with an example and readers an empty state', () => {
    const writer = renderCompany(null, true)
    expect(writer).not.toContain('Nenhuma orientação ainda')
    expect(writer).toContain('placeholder="Ex.: leia a trajetória')
    const reader = renderCompany(null, false)
    expect(reader).toContain('Nenhuma orientação ainda')
    expect(reader).toContain('O time de Gente ainda não escreveu uma orientação.')
  })
})

describe('opening guidance', () => {
  it('puts the company text next to the editor of this opening', () => {
    const html = renderOpening({ company, opening, canWrite: true })
    expect(html).toContain('Para toda a empresa')
    expect(html).toContain('Só nesta vaga')
    expect(html).toMatch(/<label[^>]*class="e-visually-hidden">Orientação só desta vaga<\/label>/)
    expect(html).toContain('Atendimento em escola, loja ou telemarketing')
    expect(html).toContain('href="/openings/settings"')
  })

  it('keeps it read only for the leader', () => {
    const html = renderOpening({ company, opening: null, canWrite: false })
    expect(html).not.toContain('<textarea')
    expect(html).not.toContain('href="/openings/settings"')
    expect(html).toContain('O time de Gente ainda não escreveu uma orientação.')
    expect(html).toContain('Só o time de Gente muda este texto.')
  })
})

describe('opening guidance loading', () => {
  it('keeps the two boxes of the opening guidance while it loads', () => {
    const html = renderToStaticMarkup(<OpeningGuidanceLoading />)
    expect(html).toContain('<div class="rc-guidance-cols" role="status" aria-busy="true">')
    expect(html).toContain('<span class="rc-box-title">Para toda a empresa</span>')
    expect(html).toContain('<span class="rc-box-title">Só nesta vaga</span>')
    expect(html).toContain('class="sk-bone rc-bone-textarea"')
  })
})

describe('guidance routes', () => {
  it('opens the recruiting settings with a skeleton first', () => {
    const html = renderSignedIn('/openings/settings', fixtureSession, [feature])
    expect(html).toContain('<span aria-current="page">Configurações do recrutamento</span>')
    expect(html).toContain('role="status"')
  })

  it('draws the settings skeleton with the section headers and a form shaped like the page', () => {
    const html = renderSignedIn('/openings/settings', fixtureSession, [feature])
    expect(html).toContain('<p class="rc-account-what">Por onde a IA escreve e lê os e-mails')
    expect(html).toContain('<p>A triagem lê este texto em todas as vagas.</p>')
    expect(html.match(/class="sk-bone rc-bone-textarea"/g)).toHaveLength(1)
    expect(html.match(/class="sk-bone rc-bone-button"/g)).toHaveLength(1)
    expect(html).not.toContain('sk-form')
  })
})
