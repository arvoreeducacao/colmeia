import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { renderSignedIn } from '../../app/test-render.js'
import { fixtureSession } from '../../session/fixture-session.js'
import { buildExampleData } from './api/example-data.js'
import { scenarioInputSchema } from './api/schemas.js'
import { feature } from './feature.js'
import { emptyScenarioForm, type ScenarioForm, splitLines, validateScenario } from './scenarios.js'
import { ScenariosView } from './scenarios-page.js'

const now = new Date(2026, 11, 15, 15, 0)
const { scenarios } = buildExampleData(now)
const noop = async () => {}

const filled: ScenarioForm = {
  ...emptyScenarioForm,
  title: 'Secretária que filtra',
  kind: 'objection',
  difficulty: 'hard',
  personaName: 'Vera',
  personaRole: 'secretária',
  schoolName: 'Escola Exemplo',
  manner: 'Educada e desconfiada.',
  facts: 'A diretora só atende à tarde.\n\n  Não passa ligação de venda.  ',
  objections: 'Ela está em reunião.',
  acceptance: 'a pessoa explica em uma frase por que liga',
  briefing: 'Você quer falar com a diretora.',
  objective: 'Conseguir o horário da diretora',
  scorecard: 'Explicou o motivo?\nPediu o horário?',
  estimatedMinutes: '4',
}

describe('scenario form', () => {
  it('turns the form into the input the server accepts', () => {
    const result = validateScenario(filled)
    expect(result.errors).toBeUndefined()
    expect(result.input?.persona.facts).toEqual([
      'A diretora só atende à tarde.',
      'Não passa ligação de venda.',
    ])
    expect(result.input?.persona).not.toHaveProperty('greeting')
    expect(result.input?.evalPrompt).toBeNull()
    expect(result.input?.estimatedMinutes).toBe(4)
    expect(scenarioInputSchema.parse(result.input)).toEqual(result.input)
  })

  it('keeps the optional greeting and correction guidance when written', () => {
    const result = validateScenario({
      ...filled,
      greeting: ' Escola Exemplo, bom dia. ',
      evalPrompt: 'Nota baixa sem data.',
    })
    expect(result.input?.persona.greeting).toBe('Escola Exemplo, bom dia.')
    expect(result.input?.evalPrompt).toBe('Nota baixa sem data.')
  })

  it('marks every field that is missing or too long', () => {
    const result = validateScenario({
      ...emptyScenarioForm,
      title: 'x'.repeat(161),
      facts: Array.from({ length: 13 }, (_, i) => `fato ${i}`).join('\n'),
      objections: 'y'.repeat(401),
      estimatedMinutes: '2,5',
    })
    expect(result.errors).toMatchObject({
      title: 'Use até 160 caracteres.',
      personaName: 'Preencha este campo.',
      briefing: 'Preencha este campo.',
      scorecard: 'Preencha este campo.',
      facts: 'Use até 12 linhas.',
      objections: 'Cada linha pode ter até 400 caracteres.',
      estimatedMinutes: 'Use um número inteiro de 1 a 30.',
    })
    expect(result.errors).not.toHaveProperty('greeting')
    expect(result.errors).not.toHaveProperty('evalPrompt')
  })

  it('splits lines without blanks', () => {
    expect(splitLines(' a \n\n b\n')).toEqual(['a', 'b'])
  })
})

describe('scenarios view', () => {
  it('lists each scenario with its client and a way to remove it', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <ScenariosView scenarios={scenarios} onAdd={noop} onRemove={noop} />
      </MemoryRouter>,
    )
    expect(html).toContain('Diretora que pede desconto')
    expect(html).toContain('Sônia, diretora · Escola Horizonte')
    expect(html).toContain('Objeção')
    expect(html).toContain('Difícil')
    expect(html).toContain('7 min')
    expect(html).toContain('aria-label="Remover o cenário Coordenadora sem tempo"')
    expect(html).toContain('aria-expanded="false"')
    expect(html).toContain('Novo cenário')
  })

  it('shows an empty state without scenarios', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <ScenariosView scenarios={[]} onAdd={noop} onRemove={noop} />
      </MemoryRouter>,
    )
    expect(html).toContain('Nenhum cenário ainda')
  })

  it('opens a form with own controls and labelled fields', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <ScenariosView scenarios={[]} onAdd={noop} onRemove={noop} initialAdding />
      </MemoryRouter>,
    )
    expect(html).toContain('role="combobox"')
    expect(html).toContain('role="radiogroup"')
    expect(html).toMatch(/<label[^>]*>Nome do cenário<\/label><input[^>]*maxLength="160"/)
    expect(html).toContain('Uma por linha, até 12.')
    expect(html).toContain('Criar cenário')
    expect(html).not.toContain('Nenhum cenário ainda')
  })

  it('opens from the assessments route with a skeleton', () => {
    const html = renderSignedIn('/assessments/sales-call/scenarios', fixtureSession, [feature])
    expect(html).toContain(
      '<div class="sk sk-detail-wrap" role="status" aria-live="polite" aria-busy="true">',
    )
    expect(html).toContain('Cenários da ligação simulada')
    expect(html).toContain('e-model-summary-bone')
    expect(html).not.toContain('disabled=""')
    expect(html).toContain('class="sk-tabs"')
    expect(html.match(/class="sk-detail-part"/g)).toHaveLength(3)
  })
})
