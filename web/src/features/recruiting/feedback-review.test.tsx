import { renderToStaticMarkup } from 'react-dom/server'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { describe, expect, it } from 'vitest'
import { buildExampleData, exampleIds } from './api/example-data.js'
import { createMockRecruitingClient } from './api/mock.js'
import type { WaitingFeedback, WaitingFeedbackItem } from './api/schemas.js'
import { FeedbackReviewView, factsOf, footHint, nextOf } from './feedback-review.js'
import { feedbackReviewPath } from './rejections-page.js'

const now = new Date(2026, 11, 15, 15, 0)

const item = (over: Partial<WaitingFeedbackItem> & { id: string }): WaitingFeedbackItem => ({
  candidateName: 'Lia Prado',
  stage: 'Triagem',
  score: 4.2,
  reason: 'Não vendeu para escolas.',
  byAgent: true,
  rejectedAt: null,
  text: 'Oi, Lia. Desta vez você não segue.',
  sendsAt: null,
  approved: false,
  failed: false,
  ...over,
})

const lia = item({ id: 'a' })
const teo = item({ id: 'b', candidateName: 'Téo Matos', score: null })
const review: WaitingFeedback = {
  approval: true,
  channel: 'email',
  subject: 'Sua candidatura para Analista de Dados',
  openingTitle: 'Analista de Dados',
  items: [lia, teo],
}

const render = (over: Partial<WaitingFeedback> = {}) =>
  renderToStaticMarkup(
    <RouterProvider
      router={createMemoryRouter([
        {
          path: '/',
          element: (
            <FeedbackReviewView
              openingId={exampleIds.sdrOpening}
              review={{ ...review, ...over }}
              onSend={async () => {}}
              onHold={async () => {}}
              onKeep={async () => {}}
            />
          ),
        },
      ])}
    />,
  )

describe('reading the feedback messages', () => {
  it('opens on the first one with the whole text ready to edit', () => {
    const html = render()
    expect(html).toContain('Sua candidatura para Analista de Dados')
    expect(html).toContain('Oi, Lia. Desta vez você não segue.</textarea>')
    expect(html).toContain('aria-label="Texto da devolutiva para Lia"')
    expect(html).toContain('Não vendeu para escolas.')
    expect(html).toContain('1 de 2')
    expect(html).toContain('Enviar e ver a próxima')
    expect(html).toContain('Sai por e-mail.')
  })

  it('drops the step to the next one on the last message', () => {
    const html = render({ items: [lia] })
    expect(html).toContain('>Enviar</button>')
    expect(html).not.toContain('1 de 1')
  })

  it('leaves out what was already sent, and says when nothing waits', () => {
    expect(render({ items: [{ ...lia, approved: true }, teo] })).not.toContain('Lia Prado')
    const empty = render({ items: [] })
    expect(empty).toContain('Nenhuma devolutiva esperando')
    expect(empty).toContain(`href="/openings/${exampleIds.sdrOpening}/rejections"`)
  })

  it('says when the AI sends by itself, and when the last try failed', () => {
    const at = new Date(2026, 11, 15, 16, 5).toISOString()
    expect(footHint(review, { ...lia, sendsAt: at })).toBe('A IA manda por e-mail às 16:05.')
    expect(footHint({ ...review, channel: 'whatsapp_or_email' }, lia)).toContain('Sai por WhatsApp se')
    expect(render({ items: [{ ...lia, failed: true }] })).toContain(
      'Confira a conversa antes de enviar de novo.',
    )
  })

  it('goes to the next message, or back when it was the last one', () => {
    expect(nextOf([lia, teo], 'a')).toBe(teo)
    expect(nextOf([lia, teo], 'b')).toBe(lia)
    expect(nextOf([lia], 'a')).toBeNull()
    expect(factsOf(lia)).toBe('Triagem · nota 4,2')
    expect(factsOf(teo)).toBe('Triagem')
  })

  it('sends, holds and brings back in the example data', async () => {
    const client = createMockRecruitingClient({ data: buildExampleData(now), now: () => now })
    const items = async () => (await client.getWaitingFeedback(exampleIds.sdrOpening)).items
    const [first, second] = await items()
    if (!first || !second) throw new Error('expected two messages')
    await client.sendFeedback(first.id, 'Oi. Texto revisto.')
    expect((await items()).find((each) => each.id === first.id)?.approved ?? true).toBe(true)
    await client.holdFeedback(first.id)
    expect((await items()).find((each) => each.id === first.id)?.approved).toBe(false)
    await client.keepCandidate(second.id)
    expect((await items()).map((each) => each.id)).not.toContain(second.id)
    expect(feedbackReviewPath('x')).toBe('/openings/x/rejections/review')
  })
})
