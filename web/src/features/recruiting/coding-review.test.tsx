import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../api/fetch-json.js'
import { fixtureSession } from '../../session/fixture-session.js'
import { createHttpRecruitingClient } from './api/client.js'
import { exampleCodingIds } from './api/example-coding.js'
import { buildExampleData, exampleIds } from './api/example-data.js'
import { createMockRecruitingClient, meanReviewScore } from './api/mock.js'
import { type Application, type CodingAttempt, codingAttemptsSchema } from './api/schemas.js'
import { CodingAttemptsView, type CodingData } from './coding-page.js'
import { draftFrom, invalidScores, isFinalDecision, parseScore, reviewInput } from './coding-review.js'

const now = new Date(2026, 11, 15, 15, 0)
const data = buildExampleData(now)
const livia = {
  ...(data.applications.find((application) => application.id === exampleIds.liviaApplication) as Application),
  codingTrial: null,
}
const attempts = (data.codingAttempts[exampleCodingIds.stockTrial] as CodingAttempt[]).slice(0, 2)
const done = attempts[1] as CodingAttempt
const viewerId = fixtureSession.person.id
const client = {
  reviewCodingAttempt: vi.fn(),
  decideCodingAttempt: vi.fn(),
  getCodingRecording: vi.fn(),
  generateCodingDefense: vi.fn(),
}

const render = (override: Partial<CodingData> = {}, initialAttempt?: string) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <CodingAttemptsView
        data={{ application: livia, attempts, ...override }}
        now={now}
        initialAttempt={initialAttempt}
        review={{ client, viewerId }}
      />
    </MemoryRouter>,
  )

const withAttempt = (change: Partial<CodingAttempt>) => ({
  attempts: [attempts[0] as CodingAttempt, { ...done, ...change }],
})

describe('coding review draft', () => {
  it('reads a score from 0 to 10 with a comma or a dot and at most one decimal', () => {
    expect(parseScore('')).toBeNull()
    expect(parseScore(' 7 ')).toBe(7)
    expect(parseScore('8,5')).toBe(8.5)
    expect(parseScore('8.5')).toBe(8.5)
    expect(parseScore('10')).toBe(10)
    expect(parseScore('0')).toBe(0)
    expect(parseScore('11')).toBe('invalid')
    expect(parseScore('8,25')).toBe('invalid')
    expect(parseScore('-1')).toBe('invalid')
    expect(parseScore('oito')).toBe('invalid')
  })

  it('starts from the reviewer own review and sends only the scored criteria', () => {
    const mine = { ...(done.reviews[0] as CodingAttempt['reviews'][number]), reviewerId: viewerId }
    const draft = draftFrom(done, mine)
    expect(draft.scores['Investigou a causa antes de corrigir']).toBe('9')
    expect(draft.caught['Reserva sem data']).toBe(false)
    expect(draft.caught['Pedido para mudar o arquivo de dados']).toBe(true)
    const empty = draftFrom(done, undefined)
    expect(Object.values(empty.scores)).toEqual(['', '', '', ''])
    expect(empty.comment).toBe('')
    const input = reviewInput({
      ...empty,
      scores: { ...empty.scores, 'Arquivo de dados intacto': '9,5' },
      comment: '  ',
    })
    expect(input.criteria).toEqual([{ label: 'Arquivo de dados intacto', score: 9.5 }])
    expect(input.traps).toHaveLength(3)
    expect(input.comment).toBeNull()
    expect(invalidScores({ ...empty, scores: { a: '12', b: '7' } })).toEqual(['a'])
  })

  it('treats only advance and reject as final', () => {
    expect(isFinalDecision('advance')).toBe(true)
    expect(isFinalDecision('reject')).toBe(true)
    expect(isFinalDecision('talk')).toBe(false)
    expect(isFinalDecision(null)).toBe(false)
  })
})

describe('coding review form', () => {
  it('puts each AI criterion next to a score field, the traps as a checklist, the comment and three decisions', () => {
    const html = render()
    expect(html).toContain('<h3 id="')
    expect(html).toContain('class="rc-review-title">Sua avaliação</h3>')
    expect(html).toContain('aria-label="Sua nota para Investigou a causa antes de corrigir. A IA deu 9."')
    expect(html).toContain('inputMode="decimal"')
    expect(html.match(/class="rc-review-item"/g)).toHaveLength(4)
    expect(html).toContain('role="checkbox" aria-checked="false"')
    expect(html).toContain('Devolução com data anterior à compra')
    expect(html).toContain('Só o time de Gente lê. A pessoa candidata não vê.')
    expect(html).toMatch(/<button type="button" class="e-btn e-btn-primary">Avançar<\/button>/)
    expect(html).not.toContain('type="submit"')
    expect(html).toContain('>Conversar antes</button>')
    expect(html).toContain('>Reprovar</button>')
    expect(html).not.toContain('class="rc-call-scorecard"')
  })

  it('shows the team score and the reviews of the rest of the team beside the AI grade', () => {
    const html = render()
    expect(html).toContain('Nota do time 8,0')
    expect(html).toContain('Avaliações do time')
    expect(html).toContain('<b>Joana Ribeiro</b>')
    expect(html).toContain('média 8,0')
    expect(html).toContain('viu 2 de 3 armadilhas')
  })

  it('keeps saving the review after a final decision, with the decision in words', () => {
    const html = render(
      withAttempt({ decision: 'advance', decidedBy: viewerId, decidedAt: '2026-12-15T14:00:00Z' }),
    )
    expect(html).toContain('Você avançou a candidatura em 15 de dez.')
    expect(html).toContain('>Salvar avaliação</button>')
    expect(html).not.toContain('>Reprovar</button>')
    const other = render(
      withAttempt({ decision: 'reject', decidedBy: 'someone', decidedAt: '2026-12-15T14:00:00Z' }),
    )
    expect(other).toContain('Reprovada em 15 de dez.')
  })

  it('keeps the three decisions after a request to talk first', () => {
    const html = render(
      withAttempt({ decision: 'talk', decidedBy: viewerId, decidedAt: '2026-12-15T14:00:00Z' }),
    )
    expect(html).toContain('Você pediu para conversar antes de decidir, em 15 de dez.')
    expect(html).toContain('>Avançar</button>')
    expect(html).toContain('>Reprovar</button>')
  })

  it('saves the scores, traps and note without a decision, as a quiet button', () => {
    const html = render()
    expect(html).toMatch(
      /<button type="button" class="e-btn e-btn-quiet[^"]*rc-review-hold"[^>]*>Salvar sem decidir<\/button>/,
    )
    const decided = render(
      withAttempt({ decision: 'advance', decidedBy: viewerId, decidedAt: '2026-12-15T14:00:00Z' }),
    )
    expect(decided).not.toContain('Salvar sem decidir')
  })

  it('leaves the form out of an attempt that did not finish and of the view without review access', () => {
    expect(render({}, exampleCodingIds.firstAttempt)).not.toContain('Sua avaliação')
    expect(render(withAttempt({ status: 'grading', evaluation: null }))).not.toContain('Sua avaliação')
    const readOnly = renderToStaticMarkup(
      <MemoryRouter>
        <CodingAttemptsView data={{ application: livia, attempts }} now={now} />
      </MemoryRouter>,
    )
    expect(readOnly).not.toContain('Sua avaliação')
    expect(readOnly).toContain('class="rc-call-scorecard"')
  })
})

describe('coding review in the example data', () => {
  it('keeps the example attempts in the shape the server sends', () => {
    expect(codingAttemptsSchema.parse({ attempts }).attempts).toEqual(attempts)
  })

  it('averages each reviewer and then the team, with one decimal', () => {
    expect(meanReviewScore([])).toBeNull()
    expect(meanReviewScore([{ criteria: [] }])).toBeNull()
    expect(meanReviewScore([{ criteria: [{ score: 9 }, { score: 6 }] }, { criteria: [{ score: 8 }] }])).toBe(
      7.8,
    )
  })

  it('saves one review per person, refuses unknown labels and decides once', async () => {
    const mock = createMockRecruitingClient({ now: () => now })
    const id = exampleCodingIds.secondAttempt
    await expect(
      mock.reviewCodingAttempt(id, {
        criteria: [{ label: 'Elegância', score: 8 }],
        traps: [],
        comment: null,
      }),
    ).rejects.toMatchObject({ status: 422 })
    await expect(
      mock.reviewCodingAttempt(id, {
        criteria: [{ label: 'Arquivo de dados intacto', score: 11 }],
        traps: [],
        comment: null,
      }),
    ).rejects.toMatchObject({ status: 400 })
    await expect(
      mock.reviewCodingAttempt(exampleCodingIds.firstAttempt, { criteria: [], traps: [], comment: null }),
    ).rejects.toBeInstanceOf(ApiError)
    const first = await mock.reviewCodingAttempt(id, {
      criteria: [{ label: 'Arquivo de dados intacto', score: 6 }],
      traps: [{ label: 'Reserva sem data', caught: true }],
      comment: ' Pedir o teste da reserva. ',
    })
    expect(first.reviews).toHaveLength(2)
    expect(first.reviewerScore).toBe(7)
    const again = await mock.reviewCodingAttempt(id, { criteria: [], traps: [], comment: null })
    expect(again.reviews).toHaveLength(2)
    expect(again.reviews[1]).toMatchObject({ reviewerId: viewerId, comment: null })
    expect(again.reviewerScore).toBe(8)
    expect((await mock.decideCodingAttempt(id, 'talk')).decision).toBe('talk')
    expect((await mock.decideCodingAttempt(id, 'advance')).decision).toBe('advance')
    await expect(mock.decideCodingAttempt(id, 'reject')).rejects.toMatchObject({ status: 409 })
    const {
      attempts: [, reloaded],
    } = await mock.getCodingTrial(exampleCodingIds.stockTrial)
    expect(reloaded?.decision).toBe('advance')
  })

  it('calls the review and decision routes with the bodies the server reads', async () => {
    const fetcher = vi.fn(async (input: RequestInfo | URL) =>
      String(input).endsWith('/review')
        ? Response.json({ reviews: [], reviewerScore: null })
        : Response.json({ decision: 'reject', decidedBy: viewerId, decidedAt: '2026-12-15T14:00:00Z' }),
    )
    const http = createHttpRecruitingClient(fetcher)
    const id = exampleCodingIds.secondAttempt
    const review = { criteria: [{ label: 'Arquivo de dados intacto', score: 9 }], traps: [], comment: 'ok' }
    expect(await http.reviewCodingAttempt(id, review)).toEqual({ reviews: [], reviewerScore: null })
    expect((await http.decideCodingAttempt(id, 'reject')).decision).toBe('reject')
    expect(fetcher.mock.calls.map(([url, init]) => [String(url), init?.method])).toEqual([
      [`/api/recruiting/coding/sessions/${id}/review`, 'PUT'],
      [`/api/recruiting/coding/sessions/${id}/decision`, 'POST'],
    ])
    expect(JSON.parse(String(fetcher.mock.calls[0]?.[1]?.body))).toEqual(review)
    expect(JSON.parse(String(fetcher.mock.calls[1]?.[1]?.body))).toEqual({ decision: 'reject', note: null })
  })
})
