import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { renderSignedIn } from '../../app/test-render.js'
import { fixtureSession } from '../../session/fixture-session.js'
import {
  buildExampleCallExercises,
  buildExampleCallPlans,
  buildExampleScenarios,
} from './api/example-sales-call.js'
import { callExerciseInputSchema, type OpeningCallPlan } from './api/schemas.js'
import { emptyCase, emptyExercise, parseHistory, validateExercise } from './call-exercises.js'
import { CallExercisesView } from './call-exercises-page.js'
import { type CallPlanData, CallPlanView, movedCall, startingPlan } from './call-plan-page.js'
import { feature } from './feature.js'

const noop = async () => {}
const data: CallPlanData = {
  openings: buildExampleCallPlans(),
  scenarios: buildExampleScenarios(),
  exercises: buildExampleCallExercises(),
}
const page = (over: Partial<CallPlanData> = {}, openingId = '') =>
  renderToStaticMarkup(
    <MemoryRouter>
      <CallPlanView
        data={{ ...data, ...over }}
        openingId={openingId}
        onOpening={() => undefined}
        onSave={noop}
      />
    </MemoryRouter>,
  )

describe('call plan of an opening', () => {
  it('shows what the opening uses, in order', () => {
    const html = page()
    expect(html.indexOf('Diretora que pede desconto')).toBeLessThan(html.indexOf('Coordenadora sem tempo'))
    expect(html).toContain('Uma plataforma de leitura digital')
    expect(html).not.toContain('Esta vaga usa o padrão')
  })

  it('starts from the standard when the opening has no plan', () => {
    const plain = data.openings[1] as OpeningCallPlan
    expect(startingPlan(plain, data)).toMatchObject({
      scenarioIds: data.scenarios.map((scenario) => scenario.id),
      exerciseId: data.exercises[0]?.id,
      inviteDays: 7,
    })
    expect(page({}, plain.openingId)).toContain('Esta vaga usa o padrão')
    expect(movedCall(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b'])
  })

  it('says what is missing before planning', () => {
    expect(page({ openings: [] })).toContain('Nenhuma vaga usa a ligação simulada')
    expect(page({ scenarios: [] })).toContain('Crie um cenário primeiro')
  })
})

describe('call exercises', () => {
  const filled = {
    ...emptyExercise(),
    title: 'Preço',
    objective: 'Responder com uma faixa',
    instructions: 'Mude só o preço.',
    baseContent: '# Preço\nNunca fale de preço.',
    sectionTitle: 'Preço',
    cases: [
      {
        ...emptyCase('target'),
        label: 'Perguntou',
        history: 'Escola: Quanto custa?',
        reference: 'Vamos marcar?',
        wrong: 'Fugiu.',
      },
      {
        ...emptyCase('control'),
        label: 'Horário',
        history: 'IA: Pode terça?\nescola: Pode.',
        reference: 'Combinado.',
      },
    ],
  }

  it('reads the conversation line by line', () => {
    expect(parseHistory('IA: Oi\nEscola: Olá: tudo bem?')).toEqual([
      { speaker: 'ai', text: 'Oi' },
      { speaker: 'lead', text: 'Olá: tudo bem?' },
    ])
    for (const wrong of ['', 'sem nome', 'Escola: Oi\nIA: Olá']) expect(parseHistory(wrong)).toBeNull()
  })

  it('accepts a complete exercise and marks what is wrong', () => {
    const { input } = validateExercise(filled)
    expect(callExerciseInputSchema.parse(input).cases.map((item) => item.id)).toEqual(['case-1', 'case-2'])
    expect(validateExercise({ ...filled, sectionTitle: 'Outra' }).errors).toHaveProperty('sectionTitle')
    expect(validateExercise({ ...filled, cases: filled.cases.slice(0, 1) }).errors).toHaveProperty('cases')
    expect(Object.keys(validateExercise(emptyExercise()).errors ?? {}).length).toBeGreaterThan(8)
  })

  it('lists the exercises and opens from the address', () => {
    const list = (exercises = data.exercises) =>
      renderToStaticMarkup(
        <MemoryRouter>
          <CallExercisesView exercises={exercises} onAdd={noop} onRemove={noop} />
        </MemoryRouter>,
      )
    expect(list()).toContain('Contato errado')
    expect(list([])).toContain('Nenhum exercício ainda')
    expect(renderSignedIn('/assessments/sales-call/exercises', fixtureSession, [feature])).toContain(
      'Exercícios de corrigir a IA',
    )
  })
})
