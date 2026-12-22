import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { type ReceivedBy, receivedBySchema } from '../feedback/api.js'
import { PersonFeedbacksView } from './person-feedbacks.js'

const item: ReceivedBy['items'][number] = {
  id: 'f1',
  source: 'written',
  giver: { id: 'igor', name: 'Igor' },
  receiver: { id: 'lara', name: 'Lara' },
  leader: null,
  at: '2026-12-22T01:30:00.000Z',
  where: 'written',
  topic: 'o painel',
  conversationId: null,
  text: 'O texto fica na página do feedback.',
  sbi: null,
  suggestion: null,
}

const render = (data: ReceivedBy) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <PersonFeedbacksView {...receivedBySchema.parse(data)} />
    </MemoryRouter>,
  )

describe('feedbacks on the person page', () => {
  it('lists what the viewer may read with a link, on the local day and without the text', () => {
    const html = render({ items: [item], recent: null })
    expect(html).toContain('Feedback de Igor sobre o painel')
    expect(html).toContain('href="/me/feedback/f1"')
    expect(html).toContain('21 de dezembro de 2026')
    expect(html).not.toContain('O texto fica')
  })

  it('gives the people team only the count', () => {
    const html = render({ items: [], recent: { count: 3, days: 60 } })
    expect(html).toContain('3 feedbacks recebidos nos últimos 60 dias')
    expect(html).not.toContain('<a')
  })

  it('shows nothing when there is nothing to read', () => {
    expect(render({ items: [], recent: null })).toBe('')
    expect(render({ items: [], recent: { count: 0, days: 60 } })).toBe('')
  })
})
