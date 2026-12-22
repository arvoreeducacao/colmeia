import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { fixtureSession } from '../../session/fixture-session.js'
import { createHttpRecruitingClient } from './api/client.js'
import { exampleCodingIds } from './api/example-coding.js'
import { buildExampleData, exampleIds } from './api/example-data.js'
import { createMockRecruitingClient } from './api/mock.js'
import { type Application, type CodingAttempt, codingAttemptsSchema } from './api/schemas.js'
import { CodingAttemptsView, type CodingData } from './coding-page.js'

const now = new Date(2026, 11, 15, 15, 0)
const data = buildExampleData(now)
const livia = {
  ...(data.applications.find((application) => application.id === exampleIds.liviaApplication) as Application),
  codingTrial: null,
}
const all = data.codingAttempts[exampleCodingIds.stockTrial] as CodingAttempt[]
const attempts = all.slice(0, 2)
const done = attempts[1] as CodingAttempt
const answered = all[2] as CodingAttempt
const client = {
  reviewCodingAttempt: vi.fn(),
  decideCodingAttempt: vi.fn(),
  getCodingRecording: vi.fn(),
  generateCodingDefense: vi.fn(),
}

const render = (override: Partial<CodingData> = {}, initialAttempt?: string, withReview = true) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <CodingAttemptsView
        data={{ application: livia, attempts, ...override }}
        now={now}
        initialAttempt={initialAttempt}
        review={withReview ? { client, viewerId: fixtureSession.person.id } : undefined}
      />
    </MemoryRouter>,
  )

describe('defense questions', () => {
  it('offers to generate them for a graded attempt, explaining what the AI reads', () => {
    const html = render()
    expect(html).toContain('Perguntas da defesa')
    expect(html).toContain('A IA lê o código, os testes, os pedidos à IA e as colagens desta tentativa')
    expect(html).toMatch(/<button type="button" class="e-btn e-btn-default" aria-describedby="[^"]+">/)
    expect(html).toContain('Gerar perguntas da defesa</button>')
  })

  it('shows code between backticks as code, with everything else as text', () => {
    const defense = {
      ...(answered.defense as NonNullable<CodingAttempt['defense']>),
      questions: [
        { question: 'O que `slice(1)` faz?', why: 'Sobrou ` sozinho', goodAnswer: '`<b>` vira texto' },
      ],
    }
    const html = render({ attempts: [{ ...done, defense }] })
    expect(html).toContain('O que <code class="rc-inline-code">slice(1)</code> faz?')
    expect(html).toContain('Sobrou ` sozinho')
    expect(html).toContain('<code class="rc-inline-code">&lt;b&gt;</code> vira texto')
  })

  it('leaves them out of an attempt that was not graded and of the view without review access', () => {
    expect(render({}, exampleCodingIds.firstAttempt)).not.toContain('Perguntas da defesa')
    expect(render({ attempts: [{ ...done, status: 'grading', evaluation: null }] })).not.toContain(
      'Perguntas da defesa',
    )
    expect(render({}, undefined, false)).not.toContain('Perguntas da defesa')
  })

  it('lists each question with why to ask it, and keeps the good answer closed', () => {
    const html = render({ attempts: [answered] })
    expect(html).not.toContain('Gerar perguntas da defesa')
    expect(html.match(/class="rc-defense-item"/g)).toHaveLength(3)
    expect(html).toContain('O enunciado fala de notas de 0 a 10. O que acontece hoje com uma nota 11?')
    expect(html).toContain('<span class="rc-defense-label">Por que perguntar: </span>')
    expect(html).toContain('<details class="rc-defense-answer"><summary>O que é uma boa resposta</summary>')
    expect(html).not.toContain('<details class="rc-defense-answer" open')
    expect(html).toContain('Sugeridas pela IA')
  })

  it('generates them in the example client only for a graded attempt and keeps them on the attempt', async () => {
    const mock = createMockRecruitingClient({ now: () => now })
    const defense = await mock.generateCodingDefense(exampleCodingIds.secondAttempt)
    expect(defense.questions.length).toBeGreaterThanOrEqual(3)
    expect(defense.questions.every((item) => item.question && item.why && item.goodAnswer)).toBe(true)
    const {
      attempts: [, reloaded],
    } = await mock.getCodingTrial(exampleCodingIds.stockTrial)
    expect(reloaded?.defense?.questions).toHaveLength(defense.questions.length)
    await expect(mock.generateCodingDefense(exampleCodingIds.firstAttempt)).rejects.toMatchObject({
      status: 409,
    })
  })

  it('posts to the defense route and reads the defense the server sends back', async () => {
    const fetcher = vi.fn(async () => Response.json({ defense: answered.defense }))
    const http = createHttpRecruitingClient(fetcher)
    expect(await http.generateCodingDefense(exampleCodingIds.thirdAttempt)).toEqual(answered.defense)
    expect(fetcher.mock.calls.map(([url, init]) => [String(url), init?.method])).toEqual([
      [`/api/recruiting/coding/sessions/${exampleCodingIds.thirdAttempt}/defense`, 'POST'],
    ])
  })

  it('reads an attempt from before the defense existed as having none', () => {
    const { defense: _, ...old } = done
    const parsed = codingAttemptsSchema.parse({ attempts: [old] })
    expect(parsed.attempts[0]?.defense).toBeNull()
  })
})
