import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { renderSignedIn } from '../../app/test-render.js'
import { fixtureSession } from '../../session/fixture-session.js'
import { exampleIds } from './api/example-data.js'
import { createMockRecruitingClient } from './api/mock.js'
import type { OpeningSources, OpeningTextDetail } from './api/schemas.js'
import { feature } from './feature.js'
import { ShareView, sharePath } from './share-page.js'
import { channelUrl, shareText } from './share-text.js'

const draft = {
  title: 'SDR Júnior',
  teamName: 'Novos Negócios',
  workplace: { mode: 'remote' as const, city: null, onsiteDays: null },
  contract: 'clt' as const,
  pay: { currency: 'BRL' as const, min: 2000, max: null, commission: false },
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
const origin = 'https://careers.example.com'

const render = (origins: OpeningSources | null) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <ShareView opening={opening} draft={draft} slug="sdr-junior" origins={origins} origin={origin} />
    </MemoryRouter>,
  )

describe('text to share an opening', () => {
  it('carries the whole text and the link of the place', () => {
    const { plain, link } = shareText('linkedin', draft, 'sdr-junior', origin)
    expect(link).toBe('https://careers.example.com/careers/sdr-junior?from=linkedin')
    expect(plain.split('\n\n').slice(0, 4)).toEqual([
      'SDR Júnior',
      'Você conversa com escolas.',
      'O que você vai fazer\n• Ligar\n• Escrever',
      'O que procuramos\n• Ouvir',
    ])
    expect(plain.endsWith(`Inscreva-se: ${link}`)).toBe(true)
  })

  it('is short on WhatsApp, with the title in bold and the message ready to send', () => {
    const { plain } = shareText('whatsapp', draft, 'sdr-junior', origin)
    expect(plain.startsWith('*SDR Júnior*\n\n')).toBe(true)
    expect(plain).not.toContain('O que procuramos')
    expect(plain).toContain('from=whatsapp')
    expect(new URL(channelUrl('whatsapp', plain) as string).searchParams.get('text')).toBe(plain)
  })

  it('points to the bio on Instagram, where a link in the caption does not open', () => {
    const { plain, link } = shareText('instagram', draft, 'sdr-junior', origin)
    expect(plain).toContain('Inscreva-se pelo link na bio.')
    expect(plain).not.toContain('https://')
    expect(link).toContain('from=instagram')
  })

  it('leaves out what the opening does not say', () => {
    const { plain } = shareText(
      'indeed',
      { ...draft, contract: null, pay: null, requirements: [] },
      'sdr-junior',
      origin,
    )
    expect(plain).not.toContain('O que procuramos')
    expect(plain).not.toContain(' · ')
    expect(channelUrl('other_site', plain)).toBeNull()
  })
})

describe('share page', () => {
  it('shows each place and where the applications came from', () => {
    const html = render({
      total: 1230,
      sources: [
        { source: 'linkedin', count: 1200 },
        { source: 'careers_page', count: 29 },
        { source: 'unknown', count: 1 },
      ],
    })
    expect(html).toContain('Copiar o texto')
    expect(html).toContain('Abrir o LinkedIn')
    expect(html).toContain('<dt>LinkedIn</dt><dd>1.200</dd>')
    expect(html).toContain('<dt>Página de vagas</dt><dd>29</dd>')
    expect(html).toContain('<dt>Outros</dt><dd>1</dd>')
    expect(html).toContain('1.230 candidaturas nesta vaga')
  })

  it('works with no application yet and when the counts do not load', () => {
    expect(render({ total: 0, sources: [] })).toContain('Ninguém se inscreveu ainda.')
    const html = render(null)
    expect(html).toContain('Não deu para carregar as contagens.')
    expect(html).toContain('Copiar o texto')
  })

  it('has its own address and example counts', async () => {
    expect(renderSignedIn(sharePath(exampleIds.sdrOpening), fixtureSession, [feature])).toContain('Divulgar')
    const client = createMockRecruitingClient()
    expect((await client.getOpeningSources(exampleIds.sdrOpening)).total).toBe(412)
  })
})
