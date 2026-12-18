import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { buildExampleData } from './api/example-data.js'
import { createMockRecruitingClient } from './api/mock.js'
import { CandidateAnswersView } from './candidate-answers.js'

const saved = {
  id: '00000000-0000-4000-8000-000000000991',
  question: 'A vaga oferece auxílio para internet?',
  answer: 'Sim: R$ 100 por mês, pagos junto com o salário.',
  at: '2026-12-18T03:22:00.000Z',
}

const show = (answers: (typeof saved)[]) =>
  renderToStaticMarkup(
    <CandidateAnswersView answers={answers} onChange={async () => {}} onRemove={async () => {}} />,
  )

describe('answers saved for candidates', () => {
  it('lists each question with the answer the AI repeats, and lets the people team edit or remove it', () => {
    const html = show([saved])
    expect(html).toContain('Respostas para candidatos')
    expect(html).toContain('A vaga oferece auxílio para internet?')
    expect(html).toContain('Sim: R$ 100 por mês, pagos junto com o salário.')
    expect(html).toContain('guardada em 18/dez')
    expect(html).toContain('>Editar</button>')
    expect(html).toContain('>Apagar</button>')
  })

  it('says where answers come from when there is none', () => {
    expect(show([])).toContain('Nenhuma resposta guardada.')
  })

  it('keeps the answer the people team gives and lets them change or remove it', async () => {
    const data = buildExampleData(new Date('2026-12-18T12:00:00.000Z'))
    const [first] = data.applications
    if (!first) throw new Error('no application in the example')
    first.teamQuestions = [
      {
        id: '00000000-0000-4000-8000-000000000992',
        question: 'Tem vale-refeição?',
        at: '2026-12-18T11:00:00.000Z',
        answer: null,
      },
    ]
    const client = createMockRecruitingClient({ data })
    const openingId = first.opening.id
    expect((await client.getCandidateAnswers(openingId)).answers).toEqual([])
    await client.answerTeamQuestion(first.id, '00000000-0000-4000-8000-000000000992', 'Sim, R$ 30 por dia.')
    const [kept] = (await client.getCandidateAnswers(openingId)).answers
    expect(kept).toMatchObject({ question: 'Tem vale-refeição?', answer: 'Sim, R$ 30 por dia.' })
    const [changed] = (await client.changeCandidateAnswer(openingId, kept?.id ?? '', 'Sim, R$ 35 por dia.'))
      .answers
    expect(changed?.answer).toBe('Sim, R$ 35 por dia.')
    expect((await client.removeCandidateAnswer(openingId, kept?.id ?? '')).answers).toEqual([])
  })
})
