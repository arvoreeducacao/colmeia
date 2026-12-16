import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { ApiError } from '../../api/fetch-json.js'
import { createMockRecruitingClient } from './api/mock.js'
import type { RequestedOpening } from './api/schemas.js'
import { failureOf, OpeningRequestSheet, RequestSent, sentLine } from './opening-request.js'
import { RecruitingProvider } from './recruiting-context.js'

const asking: RequestedOpening = {
  id: '6f9c1e2a-4b3d-4c5e-9f00-1a2b3c4d5e6f',
  title: 'SDR Júnior',
  status: 'intake',
  questions: [
    { id: 'onsite', question: 'Quantos dias no escritório?', options: ['2', '3'] },
    { id: 'start', question: 'Quando a pessoa começa?', options: [] },
  ],
}
const drafted: RequestedOpening = { ...asking, status: 'awaiting_approval', questions: [] }

const renderSent = (opening: RequestedOpening) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <RequestSent opening={opening} onClose={() => {}} />
    </MemoryRouter>,
  )

describe('opening request box', () => {
  it('asks what the leader needs with a labelled text area and waits for text to send', () => {
    const html = renderToStaticMarkup(
      <RecruitingProvider source={{ client: createMockRecruitingClient(), example: true }}>
        <OpeningRequestSheet open onClose={() => {}} onSent={() => {}} />
      </RecruitingProvider>,
    )
    expect(html).toMatch(
      /<dialog class="e-sheet" aria-labelledby="([^"]+)">.*<h2 id="\1" class="e-h2">Pedir uma vaga<\/h2>/,
    )
    expect(html).toContain('aria-label="Fechar"')
    expect(html).toMatch(
      /<label for="([^"]+)" class="rc-request-label">Do que você precisa\?<\/label><textarea[^>]*id="\1"/,
    )
    expect(html).toContain('maxLength="4000"')
    expect(html).toContain('A IA monta o rascunho e pergunta o que faltar.')
    expect(html).toMatch(
      /<button type="submit" class="e-btn e-btn-primary e-btn-sm" disabled="">Enviar pedido<\/button>/,
    )
  })

  it('keeps the sheet empty while it is closed', () => {
    const html = renderToStaticMarkup(
      <RecruitingProvider source={{ client: createMockRecruitingClient(), example: true }}>
        <OpeningRequestSheet open={false} onClose={() => {}} onSent={() => {}} />
      </RecruitingProvider>,
    )
    expect(html).not.toContain('Do que você precisa?')
    expect(html).not.toContain('<textarea')
  })

  it('sends the leader to the decision box when the agent has questions', () => {
    const html = renderSent(asking)
    expect(html).toContain('Pedido enviado')
    expect(html).toContain('A IA tem 2 perguntas para você antes de montar o rascunho de SDR Júnior.')
    expect(html).toContain(`href="/openings/${asking.id}"`)
    expect(html).toContain('Responder às perguntas')
  })

  it('points to the draft when it already waits for the people team', () => {
    expect(sentLine(drafted)).toBe(
      'O rascunho de SDR Júnior está pronto e espera a aprovação do time de Gente.',
    )
    expect(renderSent(drafted)).toContain('Ver o rascunho')
  })

  it('says why a request did not go through', () => {
    expect(failureOf(new ApiError(403, '/requests'))).toBe('forbidden')
    expect(failureOf(new ApiError(503, '/requests'))).toBe('agent')
    expect(failureOf(new ApiError(400, '/requests'))).toBe('other')
    expect(failureOf(new Error('offline'))).toBe('other')
  })
})
