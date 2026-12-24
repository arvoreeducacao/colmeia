import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { renderSignedIn } from '../../app/test-render.js'
import { fixtureSession } from '../../session/fixture-session.js'
import { buildExampleData } from './api/example-data.js'
import { writingAssessmentInputSchema } from './api/schemas.js'
import { feature } from './feature.js'
import { emptyWritingForm, validateWriting, type WritingForm, writingFormOf } from './writing-library.js'
import { WritingChoiceView, WritingLibraryView, writingSummary } from './writing-library-page.js'

const now = new Date(2026, 11, 18, 15, 0)
const { writingAssessments } = buildExampleData(now)
const noop = async () => {}
const [first] = writingAssessments
if (!first) throw new Error('example data has no written assessment')

const filled: WritingForm = {
  title: ' Responder um cliente irritado ',
  case: 'Uma diretora escreve pela terceira vez.',
  rubric: 'Reconhece o problema.\n\n  Dá um prazo.  ',
  timeLimitMinutes: '20',
  maxChars: '1500',
}

describe('written assessment form', () => {
  it('turns the form into the input the server accepts', () => {
    const result = validateWriting(filled)
    expect(result.errors).toBeUndefined()
    expect(result.input).toEqual({
      title: 'Responder um cliente irritado',
      case: 'Uma diretora escreve pela terceira vez.',
      rubric: ['Reconhece o problema.', 'Dá um prazo.'],
      timeLimitMinutes: 20,
      maxChars: 1500,
    })
    expect(writingAssessmentInputSchema.parse(result.input)).toEqual(result.input)
  })

  it('marks every field that is missing or out of range', () => {
    const result = validateWriting({
      ...emptyWritingForm,
      title: 'x'.repeat(121),
      rubric: Array.from({ length: 13 }, (_, i) => `critério ${i}`).join('\n'),
      timeLimitMinutes: '4',
      maxChars: '1.500',
    })
    expect(result.errors).toEqual({
      title: 'Use até 120 caracteres.',
      case: 'Preencha este campo.',
      rubric: 'Use até 12 linhas.',
      timeLimitMinutes: 'Use um número inteiro de 5 a 120.',
      maxChars: 'Use um número inteiro de 100 a 5.000.',
    })
  })

  it('starts the edit form from the saved assessment', () => {
    expect(validateWriting(writingFormOf(first)).input).toMatchObject({
      title: first.title,
      rubric: first.rubric,
    })
  })
})

describe('written assessment library', () => {
  it('lists each assessment with its limits, check and where it is used', () => {
    const html = renderToStaticMarkup(
      <WritingLibraryView
        entries={writingAssessments}
        canEdit
        onAdd={noop}
        onUpdate={noop}
        onArchive={noop}
      />,
    )
    expect(html).toContain('Responder um cliente irritado por e-mail')
    expect(html).toContain('até 1.500 caracteres')
    expect(html).toContain('>passou<')
    expect(html).toContain('>pede ajuste<')
    expect(html).not.toContain('a resposta fraca passou')
    expect(html).toContain('2 provas escritas, 1 pede ajuste nos critérios.')
    expect(html).toContain('class="e-model-eyebrow">Provas<')
    expect(html).toContain('Ainda não usada')
    expect(html).toContain('aria-label="Arquivar a prova Explicar um número para a liderança"')
    expect(html).toContain('Nova prova escrita')
  })

  it('reads without the edit actions outside the people team', () => {
    const html = renderToStaticMarkup(
      <WritingLibraryView
        entries={writingAssessments}
        canEdit={false}
        onAdd={noop}
        onUpdate={noop}
        onArchive={noop}
      />,
    )
    expect(html).toContain('Só o time de Gente cria e muda as provas escritas.')
    expect(html).not.toContain('Nova prova escrita')
    expect(html).not.toContain('Arquivar')
  })

  it('opens the edit form with the saved values', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <WritingLibraryView
          entries={writingAssessments}
          canEdit
          onAdd={noop}
          onUpdate={noop}
          onArchive={noop}
          initialEditing={{ kind: 'edit', entry: first }}
        />
      </MemoryRouter>,
    )
    expect(html).toContain('Editar prova escrita')
    expect(html).toMatch(/<label[^>]*>Nome da prova<\/label><input[^>]*maxLength="120"/)
    expect(html).toContain('Um critério por linha, até 12.')
    expect(html).toContain('As vagas que já usam esta prova continuam com a versão delas.')
    expect(html).toContain('Salvar a prova')
  })

  it('opens from the assessments route with a skeleton', () => {
    const html = renderSignedIn('/assessments/writing', fixtureSession, [feature])
    expect(html).toContain('Provas escritas')
    expect(html).toContain(
      '<div class="sk sk-detail-wrap" role="status" aria-live="polite" aria-busy="true">',
    )
  })

  it('sums up the time and the character limit', () => {
    expect(writingSummary({ timeLimitMinutes: 20, maxChars: 1500 })).toBe('20 min · até 1.500 caracteres')
  })
})

describe('written assessment of an opening', () => {
  const render = (current: string | null) =>
    renderToStaticMarkup(
      <MemoryRouter>
        <WritingChoiceView current={current} entries={writingAssessments} busy={false} onChange={() => {}} />
      </MemoryRouter>,
    )

  it('starts on the assessment the agent writes', () => {
    const html = render(null)
    expect(html).toContain('A IA escreve uma prova para esta vaga')
    expect(html).not.toContain('Prova da biblioteca')
  })

  it('shows the chosen library assessment with a preview', () => {
    const html = render(first.id)
    expect(html).toContain('Prova da biblioteca')
    expect(html).toContain('20 min · até 1.500 caracteres')
    expect(html).toContain('>passou<')
    expect(html).toContain(first.case)
  })

  it('cannot pick the library while it is empty', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <WritingChoiceView current={null} entries={[]} busy={false} onChange={() => {}} />
      </MemoryRouter>,
    )
    expect(html).toContain('A biblioteca ainda não tem provas escritas.')
  })
})
