import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { ExtraQuestionsForm, ExtraQuestionsView } from './extra-questions.js'
import { approveQuestions, type QuestionsState, saveQuestionDraft } from './probation-api.js'

const view = (person: string[], leader: string[], draft: QuestionsState['draft'] = null) =>
  renderToStaticMarkup(
    <ExtraQuestionsView questions={{ person, leader, draft }} onEdit={() => {}} approve={async () => {}} />,
  )

describe('the extra questions of the 90 days', () => {
  it('says that nothing is added while the lists are empty', () => {
    expect(view([], [])).toContain('Nenhuma pergunta a mais. A Colmeia só pergunta como está sendo.')
  })

  it('lists what goes to the person and to the leader', () => {
    const html = view(['O que falta aprender?'], [])
    expect(html).toContain('1 pergunta')
    expect(html).toContain('O que falta aprender?')
    expect(html).toContain('Para a liderança (opcional)')
    expect(html).toContain('A liderança e o time de Gente leem as respostas.')
    expect(html).toContain('A pessoa não lê.')
  })

  it('shows the draft, says it is not sent and asks for the approval', () => {
    const draft = { person: ['Pergunta sugerida?'], leader: [], suggested: true }
    const suggested = view([], [], draft)
    expect(suggested).toContain('Pergunta sugerida?')
    expect(suggested).toContain('Nada é enviado até o time de Gente aprovar.')
    expect(suggested).toContain('Aprovar as perguntas')
    expect(view(['Já aprovada?'], [], { ...draft, suggested: false })).toContain(
      'seguem saindo as perguntas aprovadas antes',
    )
    expect(view(['Já aprovada?'], [])).not.toContain('Aprovar as perguntas')
  })

  it('saves the draft and the approval in different addresses', async () => {
    const answer = { person: ['Uma pergunta'], leader: [], draft: null }
    const fetcher = vi.fn(async (_path: string, _init: RequestInit) => Response.json(answer))
    const send = fetcher as unknown as typeof fetch
    await saveQuestionDraft(answer, send)
    expect(await approveQuestions(answer, send)).toEqual(answer)
    expect(fetcher.mock.calls.map(([path]) => path)).toEqual([
      '/api/reviews/probation/questions/draft',
      '/api/reviews/probation/questions',
    ])
    expect(fetcher.mock.calls[0]?.[1].body).toBe(JSON.stringify({ person: ['Uma pergunta'], leader: [] }))
  })

  it('edits the two lists in one form', () => {
    const html = renderToStaticMarkup(
      <ExtraQuestionsForm
        questions={{ person: ['O que falta aprender?'], leader: [] }}
        save={async () => {}}
        onClose={() => {}}
      />,
    )
    expect(html).toContain('O que falta aprender?</textarea>')
    expect(html.match(/Adicionar pergunta/g)).toHaveLength(2)
  })
})
