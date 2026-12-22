import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { CallStep, Exercise, ExerciseTest, Overview, StepStatus } from './api.js'
import { CallEnd } from './call-end.js'
import { CallEntry, entrySteps } from './call-entry.js'
import { StageHead } from './call-page.js'
import { doneTitle, duration, stageOf, startTitle } from './copy.js'
import { ExercisePanel, progressText, TestResult, testsLeftText } from './exercise-panel.js'
import { litBars, type MicrophoneState, microphoneFailure } from './use-microphone.js'

const step = (number: number, status: StepStatus): CallStep => ({
  step: number,
  title: number === 1 ? 'Diretora sem tempo' : 'Retomada',
  personaName: 'Marta Reis',
  personaRole: 'diretora',
  schoolName: 'Escola Horizonte',
  briefing: ['A escola usa livros impressos.'],
  objective: 'Marcar uma reunião',
  estimatedMinutes: 6,
  status,
  triesLeft: 2,
  durationSeconds: status === 'done' ? 252 : null,
})

const exercise: Exercise = {
  title: 'Preço',
  objective: 'Responder com uma faixa de preço',
  instructions: 'Mude só o preço.',
  sectionTitle: 'Preço',
  content: 'Nunca fale de preço.',
  cases: [
    {
      id: 'a',
      kind: 'target',
      label: 'Perguntou o preço',
      summary: '',
      wrong: 'Mudou de assunto.',
      history: [{ speaker: 'lead', text: 'Quanto custa?' }],
      reference: 'Que tal uma ligação?',
    },
    {
      id: 'b',
      kind: 'control',
      label: 'Pediu horário',
      summary: '',
      wrong: null,
      history: [{ speaker: 'lead', text: 'Pode ser terça?' }],
      reference: 'Combinado.',
    },
  ],
  testsLeft: 4,
  delivered: null,
  tests: [
    {
      testNo: 1,
      status: 'done',
      score: 8.5,
      linesAdded: 1,
      linesRemoved: 0,
      casesDone: 2,
      delivered: false,
      result: {
        parts: { goal: 7, controls: 1, size: 0.5 },
        targetsDone: 1,
        targets: 1,
        controlsKept: 1,
        controls: 1,
        error: null,
        cases: [
          {
            caseId: 'a',
            kind: 'target',
            label: 'Perguntou o preço',
            outcome: 'done',
            outcomeLabel: 'resolveu',
            reasons: ['Deu uma faixa.'],
            reply: 'Fica entre dez e quinze reais por aluno.',
          },
        ],
      },
    },
  ],
}

const overview = (over: Partial<Overview> = {}): Overview => ({
  firstName: 'Lia',
  openingTitle: 'SDR Júnior',
  pitch: 'Uma plataforma de leitura.',
  expiresAt: '2026-12-29T15:00:00.000Z',
  consented: true,
  maxCallSeconds: 600,
  finished: false,
  exercise,
  steps: [step(1, 'pending'), step(2, 'pending')],
  ...over,
})

const entry = (state: MicrophoneState, over: Partial<Overview> = {}) =>
  renderToStaticMarkup(
    <CallEntry
      overview={overview({ consented: false, ...over })}
      microphone={{ state, level: 3, retry: () => undefined }}
      onConsent={async () => {}}
    />,
  )

describe('entry of the simulated call', () => {
  it('says what will happen, how long it takes and what the person sells', () => {
    const html = entry('ready')
    expect(html).toContain('Oi, Lia. Sua entrevista são duas ligações curtas e um exercício com a IA.')
    for (const text of [
      'Leia sobre o que você vende',
      'Ligação 2: Retomada',
      '25 min',
      'Uma plataforma de leitura.',
    ])
      expect(html).toContain(text)
    expect(html).toContain('Estamos ouvindo você')
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Ir para a ligação 1/)
  })

  it('leaves out what the opening does not have', () => {
    const plain = overview({ pitch: null, exercise: null, steps: [step(1, 'pending')] })
    expect(entrySteps(plain).map((item) => item.title)).toEqual(['Ligação 1: Diretora sem tempo'])
    expect(startTitle(plain)).toBe('Oi, Lia. Sua entrevista é uma ligação curta.')
    expect(entry('ready', plain)).not.toContain('O que você vende')
  })

  it('says what is wrong with the microphone and offers another check', () => {
    expect(entry('missing')).toContain('Não achamos um microfone')
    expect(entry('missing')).toContain('Testar de novo')
    expect(entry('unsupported')).not.toContain('Testar de novo')
    expect(microphoneFailure(new DOMException('', 'NotAllowedError'))).toBe('denied')
    expect(microphoneFailure(new DOMException('', 'NotFoundError'))).toBe('missing')
    expect(microphoneFailure(new Error('x'))).toBe('failed')
    expect([litBars(0), litBars(0.5), litBars(7), litBars(Number.NaN)]).toEqual([0, 3, 5, 0])
  })
})

describe('stages of the simulated call', () => {
  it('goes from the entry to the calls, the exercise and the end', () => {
    expect(stageOf(overview({ consented: false })).kind).toBe('entry')
    expect(stageOf(overview({ steps: [step(1, 'processing'), step(2, 'pending')] }))).toMatchObject({
      kind: 'call',
      step: { step: 2 },
    })
    expect(stageOf(overview({ steps: [step(1, 'in_call'), step(2, 'pending')] }))).toMatchObject({
      kind: 'blocked',
      step: { step: 1 },
    })
    const called = [step(1, 'done'), step(2, 'processing')]
    expect(stageOf(overview({ steps: called })).kind).toBe('exercise')
    expect(stageOf(overview({ steps: called, exercise: { ...exercise, delivered: 1 } })).kind).toBe('end')
    expect(stageOf(overview({ steps: called, exercise: null })).kind).toBe('end')
    expect(stageOf(overview({ finished: true })).kind).toBe('end')
  })

  it('marks the current stage', () => {
    const current = overview({ steps: [step(1, 'done'), step(2, 'pending')] })
    const html = renderToStaticMarkup(<StageHead overview={current} stage={stageOf(current)} />)
    expect(html.match(/aria-current="step"/g)).toHaveLength(1)
    expect(html).toMatch(/aria-current="step">\s*Ligação 2/)
  })

  it('ends with what the person did, without saying that a missed call arrived', () => {
    const done = overview({ steps: [step(1, 'done'), step(2, 'done')] })
    expect(doneTitle(done)).toBe('Pronto, Lia. As três etapas chegaram para o time.')
    expect(renderToStaticMarkup(<CallEnd overview={done} />)).toContain('4 min 12 s')
    const missed = overview({ steps: [step(1, 'done'), step(2, 'failed')] })
    expect([duration(45), duration(240)]).toEqual(['45 s', '4 min'])
    expect(doneTitle(missed)).toBe('Pronto, Lia. Você terminou esta etapa.')
    expect(renderToStaticMarkup(<CallEnd overview={missed} />)).toContain('Não aconteceu')
  })
})

describe('exercise of the candidate', () => {
  it('shows where the AI was wrong, what it answered now and which test is delivered', () => {
    const html = renderToStaticMarkup(
      <ExercisePanel token="abcdefghijklmnopqrstuvwxyz" exercise={exercise} onChange={async () => {}} />,
    )
    for (const text of [
      'Aqui ela errou',
      'Ver a conversa em que ela já acertava',
      'trecho “Preço”',
      '4 testes restantes.',
      'Fica entre dez e quinze reais por aluno.',
      'Você entrega a versão do teste 1',
    ])
      expect(html).toContain(text)
  })

  it('asks for a test before the delivery and lets the person choose among tests', () => {
    const empty = renderToStaticMarkup(
      <ExercisePanel
        token="abcdefghijklmnopqrstuvwxyz"
        exercise={{ ...exercise, tests: [] }}
        onChange={async () => {}}
      />,
    )
    expect(empty).toContain('Teste pelo menos uma vez antes de entregar.')
    const [first] = exercise.tests
    if (!first) throw new Error('missing test')
    const second = { ...first, testNo: 2, score: 9 }
    const html = renderToStaticMarkup(
      <TestResult tests={[first, second]} shown={second} onShow={() => undefined} />,
    )
    expect(html).toContain('Teste 1 · nota 8,5')
    expect(html).toContain('O que a IA respondeu no teste 2')
    const running = {
      ...(exercise.tests[0] as ExerciseTest),
      status: 'running' as const,
      result: null,
      casesDone: 1,
    }
    expect(progressText(running, 3)).toBe('Testando: 1 de 3 conversas')
    expect([0, 1, 2].map(testsLeftText)).toEqual([
      'Você já usou os testes.',
      '1 teste restante.',
      '2 testes restantes.',
    ])
  })
})
