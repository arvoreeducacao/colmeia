import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { movedRows } from '../learning/question-rows.js'
import { approveQuestions, type QuestionsState, saveQuestionDraft } from './probation-api.js'
import { QuestionsEditor, QuestionsLineView, SlackPreview } from './probation-questions.js'

const approvedAt = '2027-01-05T15:00:00.000Z'
const draft = { person: ['O que falta aprender?'], leader: ['Como foi a chegada?'], suggested: true }
const first: QuestionsState = { person: [], leader: [], approvedAt: null, draft }
const again: QuestionsState = { person: ['Já aprovada?'], leader: [], approvedAt, draft }
const approved: QuestionsState = { person: ['Já aprovada?'], leader: [], approvedAt, draft: null }

const line = (state: QuestionsState | null) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <QuestionsLineView state={state} />
    </MemoryRouter>,
  )
const editor = (state: QuestionsState) => renderToStaticMarkup(<QuestionsEditor initial={state} />)

describe('the questions of the 90 days', () => {
  it('takes one line in the list, quiet after the approval', () => {
    expect(line(first)).toContain('As conversas dos 45 e dos 90 dias estão paradas.')
    expect(line(again)).toContain('Rascunho, falta aprovar')
    expect(line(first)).toContain('href="/probation/questions"')
    expect(line(first)).not.toContain('O que falta aprender?')
    expect(line(first)).not.toContain('is-quiet')
    expect(line(approved)).toContain('Aprovadas em 5 de janeiro')
    expect(line(approved)).toContain('is-quiet')
  })

  it('opens the draft in two parts, with who reads and when it is sent', () => {
    const html = editor(first)
    expect(html).toContain('O que falta aprender?</textarea>')
    expect(html).toContain('O que a pessoa responde')
    expect(html).toContain('A liderança e o time de Gente leem.')
    expect(html).toContain('O que a liderança responde')
    expect(html).toContain('opcional')
    expect(html).toContain('a pessoa não lê.')
    expect(html).toContain('10 dias antes dos 90 dias')
    expect(html).toContain('As conversas dos 45 e dos 90 dias ficam paradas até lá.')
    expect(html).toContain('>Aprovar</button>')
    expect(html).not.toContain('Salvar rascunho')
  })

  it('says which questions are in use while the draft waits', () => {
    expect(editor(again)).toContain('Até lá, seguem as perguntas aprovadas em 5 de janeiro.')
  })

  it('has nothing to approve after the approval, and warns what an edit does', () => {
    const html = editor(approved)
    expect(html).toContain('Já aprovada?</textarea>')
    expect(html).not.toContain('>Aprovar</button>')
    expect(html).toContain('Se você editar, elas voltam para rascunho')
  })

  it('shows the whole message of each one, with the questions at the end', () => {
    const html = renderToStaticMarkup(
      <SlackPreview questions={{ person: draft.person, leader: [] }} dueOn="2027-01-05" />,
    )
    expect(html).toContain('Você está chegando aos 90 dias por aqui.')
    expect(html).toContain('Aos 45 dias')
    expect(html).toContain('Conte também:\n• O que falta aprender?')
    expect(html).toContain('Clara chega aos 90 dias de experiência em 5/1.')
    expect(html.match(/Conte também/g)).toHaveLength(1)
  })

  it('moves a question up and down', () => {
    expect(movedRows(['a', 'b', 'c'], 0, 1)).toEqual(['b', 'a', 'c'])
    expect(movedRows(['a', 'b', 'c'], 2, -1)).toEqual(['a', 'c', 'b'])
  })

  it('saves the draft and the approval in different addresses', async () => {
    const fetcher = vi.fn(async (_path: string, _init: RequestInit) => Response.json(approved))
    const send = fetcher as unknown as typeof fetch
    await saveQuestionDraft(approved, send)
    expect(await approveQuestions(approved, send)).toEqual(approved)
    expect(fetcher.mock.calls.map(([path]) => path)).toEqual([
      '/api/reviews/probation/questions/draft',
      '/api/reviews/probation/questions',
    ])
    expect(fetcher.mock.calls[0]?.[1].body).toBe(JSON.stringify({ person: ['Já aprovada?'], leader: [] }))
  })
})
