import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { renderSignedIn } from '../../app/test-render.js'
import { fixtureSession } from '../../session/fixture-session.js'
import { SessionProvider } from '../../session/session-context.js'
import { askFeedback, decide, type FeedbackItem, type Mine, mineSchema } from './api.js'
import { exampleMine } from './example.js'
import { feature } from './feature.js'
import { editOf, ReadItem, ReviewItem } from './feedback-item-page.js'
import { FeedbackBody } from './feedback-page.js'
import { dayText, findItem, shownItems } from './view.js'

const render = (node: React.ReactNode, at = '/me/feedback') =>
  renderToStaticMarkup(
    <SessionProvider session={fixtureSession}>
      <MemoryRouter initialEntries={[at]}>{node}</MemoryRouter>
    </SessionProvider>,
  )

const page = (data: Mine = exampleMine(), at?: string) =>
  render(<FeedbackBody data={data} onSaved={() => {}} />, at)

const nothing: Mine = {
  ...exampleMine(),
  waiting: [],
  received: [],
  given: [],
  team: [],
  open: [],
}
const [, forAna] = exampleMine().waiting as [FeedbackItem, FeedbackItem]
const written = exampleMine().received[1] as FeedbackItem

describe('feedback in Eu', () => {
  it('parses the example with the contract schema', () => {
    expect(mineSchema.parse(exampleMine())).toEqual(exampleMine())
  })

  it('shows the menu entry to everyone, under Eu', () => {
    const html = renderSignedIn('/me/feedback', { ...fixtureSession, roles: ['employee'] }, [feature])
    expect(html).toContain('href="/me/feedback"')
  })

  it('asks who gave the feedback to confirm it, before the lists', () => {
    const html = page()
    expect(html).toContain('A IA achou 2 feedbacks seus. Foi isso mesmo?')
    expect(html).toContain('Cada pessoa só recebe depois do seu ok.')
    expect(html).toContain('Para Lucas Andrade')
    expect(html.match(/>Confirmar</g)).toHaveLength(2)
    expect(html).toContain('href="/me/feedback/w-2"')
    expect(html).not.toContain('Na próxima, você consegue mandar na véspera?')
    expect(html.indexOf('Foi isso mesmo?')).toBeLessThan(html.indexOf('Recebidos'))
  })

  it('names a written text as one that waits for the ok, and lets the giver discard it', () => {
    const html = page({ ...nothing, waiting: [{ ...written, id: 'x' }] })
    expect(html).toContain('1 feedback espera o seu ok')
    expect(html).toContain('Descartar')
    expect(html).not.toContain('Não foi feedback')
  })

  it('shows the feedbacks of the team only to who leads', () => {
    const team = page(undefined, '/me/feedback?tab=team')
    expect(team).toContain('Do meu time')
    expect(team).toContain('de Téo Lins')
    const alone = page({ ...exampleMine(), leads: false, team: [] }, '/me/feedback?tab=team')
    expect(alone).not.toContain('Do meu time')
    expect(alone).toContain('Débora Falcão')
  })

  it('hides asking and giving while the people team has not turned it on', () => {
    const html = page({ ...nothing, enabled: false })
    expect(html).toContain('Você ainda não recebeu feedback')
    expect(html).not.toContain('Pedir feedback')
    expect(page(nothing)).toContain('Pedir feedback')
  })

  it('shows the clearer text and who reads before the ok', () => {
    const html = render(<ReviewItem item={forAna} onDecide={async () => {}} />)
    expect(html).toContain('Seu feedback para Ana')
    expect(html).toContain('Um jeito mais claro de dizer')
    expect(html).toContain('Ana Reis e a liderança direta, Téo Lins.')
    expect(html).toContain('A sugestão da IA só aparece para você.')
    expect(html).toContain('Confirmar e entregar')
    const three = render(<ReviewItem item={written} onDecide={async () => {}} />)
    expect(three.match(/<textarea/g)).toHaveLength(3)
  })

  it('tells who reads a feedback, for each side', () => {
    const received = render(<ReadItem item={written} role="received" />)
    expect(received).toContain('De Caio Prado')
    expect(received).toContain('Situação')
    expect(received).toContain('Você e a sua liderança direta leem este feedback.')
    const team = render(<ReadItem item={exampleMine().team[0] as FeedbackItem} role="team" />)
    expect(team).toContain('De Téo Lins para Lucas Andrade')
    expect(team).toContain('Você lê porque é a liderança direta de Lucas Andrade.')
    expect(team).not.toContain('Ver a conversa')
  })

  it('sends the edited text only when it changed', () => {
    expect(editOf(forAna, forAna.text ?? '', null)).toBeUndefined()
    expect(editOf(forAna, ' Outro texto. ', null)).toEqual({ text: 'Outro texto.' })
    expect(editOf(written, '', written.sbi)).toBeUndefined()
    const sbi = { situation: 'a', behavior: 'b', impact: 'c' }
    expect(editOf(written, '', sbi)).toEqual({ sbi })
  })

  it('finds by person and by words, and opens the side the link came from', () => {
    const data = exampleMine()
    expect(shownItems(data.team, { query: 'planilha', personId: '' }).map((item) => item.id)).toEqual(['t-1'])
    expect(shownItems(data.team, { query: '', personId: 'p-renata' }).map((item) => item.id)).toEqual([
      't-2',
      'g-1',
    ])
    expect(shownItems(data.received, { query: 'suporte', personId: '' }).map((item) => item.id)).toEqual([
      'r-2',
    ])
    expect(findItem(data, 'g-1')?.role).toBe('given')
    expect(findItem(data, 'g-1', 'team')?.role).toBe('team')
    expect(findItem(data, 'nobody')).toBeNull()
  })

  it('writes the day in plain words', () => {
    const now = new Date('2027-03-02T15:00:00Z')
    expect(dayText('2027-03-02T12:00:00Z', now)).toBe('hoje')
    expect(dayText('2027-03-01T12:00:00Z', now)).toBe('ontem')
    expect(dayText('2027-02-18T12:00:00Z', now)).toBe('18 de fev')
    expect(dayText('2026-12-18T12:00:00Z', now)).toBe('18 de dez de 2026')
  })

  it('sends each decision to the route of its source', async () => {
    const calls: { url: string; body: string }[] = []
    const fetcher = (async (url: string, init: RequestInit) => {
      calls.push({ url, body: String(init.body) })
      return new Response(JSON.stringify(exampleMine()), { status: 200 })
    }) as unknown as typeof fetch
    await askFeedback('p-caio', '', fetcher)
    await decide({ id: 'w-1', source: 'heard' }, 'confirm', { text: 'Novo' }, fetcher)
    await decide({ id: 'w-1', source: 'heard' }, 'refuse', undefined, fetcher)
    await decide({ id: 'g-1', source: 'written' }, 'confirm', undefined, fetcher)
    expect(calls).toEqual([
      { url: '/api/feedback/ask', body: '{"giverId":"p-caio","topic":null}' },
      { url: '/api/feedback/heard/w-1/decide', body: '{"choice":"confirm","text":"Novo"}' },
      { url: '/api/feedback/heard/w-1/decide', body: '{"choice":"refuse"}' },
      { url: '/api/feedback/g-1/decide', body: '{"choice":"send"}' },
    ])
  })
})
