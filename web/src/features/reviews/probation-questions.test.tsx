import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { movedRows } from '../learning/question-rows.js'
import {
  approveQuestions,
  type QuestionPart,
  type QuestionsState,
  removeLeaderQuestions,
  saveQuestionDraft,
} from './probation-api.js'
import { confirmText, QuestionsEditor, QuestionsLineView, SlackPreview } from './probation-questions.js'

const approvedAt = '2027-01-05T15:00:00.000Z'
const suggestion = (question: string): QuestionPart => ({
  questions: [],
  approvedAt: null,
  draft: { questions: [question], suggested: true },
})
const inUse = (question: string): QuestionPart => ({ questions: [question], approvedAt, draft: null })
const saved = (part: QuestionPart, question: string): QuestionPart => ({
  ...part,
  draft: { questions: [question], suggested: false },
})
const leader = suggestion('Como foi a chegada?')
const first: QuestionsState = { person: suggestion('O que falta aprender?'), leader }
const again: QuestionsState = { person: saved(inUse('Já aprovada?'), 'O que mudou?'), leader }
const approved: QuestionsState = { person: inUse('Já aprovada?'), leader }

const line = (state: QuestionsState | null) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <QuestionsLineView state={state} />
    </MemoryRouter>,
  )
const editor = (state: QuestionsState) => renderToStaticMarkup(<QuestionsEditor initial={state} />)
const count = (html: string, text: string) => html.split(text).length - 1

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

  it('opens the questions of the person as a suggestion, with who reads and when it is sent', () => {
    const html = editor(first)
    expect(html).toContain('O que falta aprender?</textarea>')
    expect(html).toContain('Sugestão, falta aprovar')
    expect(html).toContain('A liderança e o time de Gente leem.')
    expect(html).toContain('10 dias antes dos 90 dias')
    expect(html).toContain(
      'A Colmeia só manda a mensagem depois da aprovação. Vale para a dos 45 e a dos 90 dias.',
    )
    expect(count(html, '>Aprovar</button>')).toBe(1)
    expect(html).not.toContain('Salvar rascunho')
  })

  it('starts with the leader off, and stays off when the questions of the person are approved', () => {
    for (const state of [first, again, approved]) {
      const html = editor(state)
      expect(html).toContain('Perguntar também à liderança')
      expect(html).toContain('>Ligar</button>')
      expect(html).toContain('A liderança não recebe mensagem aos 45 nem aos 90 dias.')
      expect(html).not.toContain('Como foi a chegada?')
    }
  })

  it('gives the leader an approval of their own once included', () => {
    const drafted = editor({ ...first, leader: saved(leader, 'Como foi a chegada?') })
    expect(drafted).toContain('Como foi a chegada?</textarea>')
    expect(drafted).toContain('a pessoa não lê.')
    expect(count(drafted, 'A Colmeia só manda a mensagem depois da aprovação.')).toBe(2)
    expect(drafted).toContain('>Desligar</button>')
    expect(count(drafted, '>Aprovar</button>')).toBe(2)
    expect(count(drafted, 'e-btn-primary')).toBe(1)
    expect(count(editor({ ...approved, leader: inUse('Fica?') }), '>Aprovar</button>')).toBe(0)
  })

  it('says in the confirmation whether the leader also gets a message', () => {
    const text = (included: boolean, at: string | null) =>
      confirmText('person', first.person, { included, approvedAt: at })
    expect(text(false, null)).toContain('A liderança não recebe mensagem: a parte dela está desligada.')
    expect(text(true, null)).toContain('só recebe a dela depois que você aprovar a parte da liderança.')
    expect(text(true, approvedAt)).toContain('A liderança também recebe a mensagem dela.')
    expect(confirmText('leader', leader, { included: true, approvedAt: null })).not.toContain('desligada')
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

  it('shows the whole message of each one that receives it, with the questions at the end', () => {
    const preview = (groups: ('person' | 'leader')[]) =>
      renderToStaticMarkup(
        <SlackPreview
          questions={{ person: ['O que falta aprender?'], leader: [] }}
          groups={groups}
          dueOn="2027-01-05"
        />,
      )
    const both = preview(['person', 'leader'])
    expect(both).toContain('Você está chegando aos 90 dias por aqui.')
    expect(both).toContain('Aos 45 dias')
    expect(both).toContain('Conte também:\n• O que falta aprender?')
    expect(both).toContain('Clara chega aos 90 dias de experiência em 5/1.')
    expect(count(both, 'Conte também')).toBe(1)
    expect(preview(['person'])).not.toContain('Clara chega aos 90 dias')
    expect(preview(['person'])).toContain('a parte dela está desligada')
    expect(both).not.toContain('a parte dela está desligada')
  })

  it('moves a question up and down', () => {
    expect(movedRows(['a', 'b', 'c'], 0, 1)).toEqual(['b', 'a', 'c'])
    expect(movedRows(['a', 'b', 'c'], 2, -1)).toEqual(['a', 'c', 'b'])
  })

  it('saves, approves and removes one part at a time', async () => {
    const fetcher = vi.fn(async (_path: string, _init: RequestInit) => Response.json(approved))
    const send = fetcher as unknown as typeof fetch
    await saveQuestionDraft('leader', ['Fica?'], send)
    expect(await approveQuestions('person', ['O que mudou?'], send)).toEqual(approved)
    await removeLeaderQuestions(send)
    expect(fetcher.mock.calls.map(([path, init]) => [init.method, path, init.body])).toEqual([
      [
        'PUT',
        '/api/reviews/probation/questions/draft',
        JSON.stringify({ respondent: 'leader', questions: ['Fica?'] }),
      ],
      [
        'PUT',
        '/api/reviews/probation/questions',
        JSON.stringify({ respondent: 'person', questions: ['O que mudou?'] }),
      ],
      ['DELETE', '/api/reviews/probation/questions/leader', undefined],
    ])
  })
})
