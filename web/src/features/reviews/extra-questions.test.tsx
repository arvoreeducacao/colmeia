import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ExtraQuestionsForm, ExtraQuestionsView } from './extra-questions.js'

const view = (person: string[], leader: string[]) =>
  renderToStaticMarkup(<ExtraQuestionsView questions={{ person, leader }} onEdit={() => {}} />)

describe('the extra questions of the 90 days', () => {
  it('says that nothing is added while the lists are empty', () => {
    expect(view([], [])).toContain('Nenhuma pergunta a mais. A Colmeia só pergunta como está sendo.')
  })

  it('lists what goes to the person and to the leader', () => {
    const html = view(['O que falta aprender?'], [])
    expect(html).toContain('1 pergunta')
    expect(html).toContain('O que falta aprender?')
    expect(html).toContain('Para a liderança')
  })

  it('edits the two lists in one form', () => {
    const html = renderToStaticMarkup(
      <ExtraQuestionsForm
        questions={{ person: ['O que falta aprender?'], leader: [] }}
        save={async () => {}}
        onClose={() => {}}
      />,
    )
    expect(html).toContain('value="O que falta aprender?"')
    expect(html.match(/Adicionar pergunta/g)).toHaveLength(2)
  })
})
