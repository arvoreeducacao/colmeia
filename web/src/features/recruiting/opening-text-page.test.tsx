import { renderToStaticMarkup } from 'react-dom/server'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { describe, expect, it } from 'vitest'
import { renderSignedIn } from '../../app/test-render.js'
import { fixtureSession } from '../../session/fixture-session.js'
import { exampleIds } from './api/example-data.js'
import { createMockRecruitingClient } from './api/mock.js'
import type { OpeningTextDetail } from './api/schemas.js'
import { feature } from './feature.js'
import { isEditable, OpeningTextView, openingTextPath } from './opening-text-page.js'

const draft = {
  title: 'SDR Júnior',
  teamName: 'Novos Negócios',
  workplace: { mode: 'remote' as const, city: null, onsiteDays: null },
  contract: 'clt' as const,
  pay: { currency: 'BRL' as const, min: 2000, max: null, commission: true },
  summary: 'Você conversa com escolas.',
  responsibilities: ['Ligar', 'Escrever'],
  requirements: ['Ouvir'],
}
const opening: OpeningTextDetail = {
  id: exampleIds.sdrOpening,
  title: draft.title,
  status: 'open',
  slug: 'sdr-junior',
  draft,
}

const render = (patch: Partial<OpeningTextDetail> = {}) => {
  const element = (
    <OpeningTextView opening={{ ...opening, ...patch }} draft={draft} onSave={() => Promise.resolve()} />
  )
  return renderToStaticMarkup(
    <RouterProvider router={createMemoryRouter([{ path: '/', element }], { initialEntries: ['/'] })} />,
  )
}

describe('opening text page', () => {
  it('lays the text out as the public page, with a name for each field', () => {
    const html = render()
    expect(html).toMatch(/<textarea[^>]*aria-label="Título da vaga"[^>]*>SDR Júnior<\/textarea>/)
    expect(html).toMatch(/<textarea[^>]*aria-label="Sobre a vaga"[^>]*>Você conversa com escolas\.</)
    expect(html).toMatch(/aria-label="O que você vai fazer, item 2"[^>]*>Escrever</)
    expect(html).toContain('aria-label="Remover o item 1 de O que procuramos"')
    expect(html.indexOf('O que você vai fazer')).toBeLessThan(html.indexOf('O que procuramos'))
  })

  it('publishes an open opening and links to its page', () => {
    const html = render()
    expect(html).toContain('href="/careers/sdr-junior"')
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*disabled=""[^>]*>Publicar<\/button>/)
  })

  it('saves an opening that waits for approval, which has no public page yet', () => {
    const html = render({ status: 'awaiting_approval', slug: null })
    expect(html).toMatch(/type="submit"[^>]*>Salvar<\/button>/)
    expect(html).not.toContain('Página da vaga')
  })

  it('edits only while the opening waits or is open', () => {
    expect(isEditable(opening)).toBe(true)
    expect(isEditable({ ...opening, status: 'changes_requested' })).toBe(true)
    expect(isEditable({ ...opening, status: 'closed' })).toBe(false)
    expect(isEditable({ ...opening, draft: null })).toBe(false)
  })

  it('opens at its own address with the skeleton', () => {
    const html = renderSignedIn(openingTextPath(exampleIds.sdrOpening), fixtureSession, [feature])
    expect(html).toContain('<span aria-current="page">Texto da vaga</span>')
    expect(html).toContain('role="status"')
    expect(html).toContain('sk-bone is-title')
  })

  it('shows the new text on the opening after saving the example', async () => {
    const client = createMockRecruitingClient()
    const { title, summary, responsibilities, requirements } = draft
    await client.saveOpeningText(exampleIds.sdrOpening, {
      title: `${title} Nordeste`,
      summary,
      responsibilities,
      requirements,
    })
    expect((await client.getOpening(exampleIds.sdrOpening)).title).toBe('SDR Júnior Nordeste')
    expect((await client.getOpeningText(exampleIds.sdrOpening)).draft?.summary).toBe(summary)
  })
})
