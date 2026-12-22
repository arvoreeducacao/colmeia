import { useState } from 'react'
import { type Exercise, type ExerciseTest, TrialRequestError, trialApi } from './api.js'

const testFailures: Record<string, string> = {
  invalid_input: 'Mude o texto antes de testar.',
  invalid_state:
    'Agora não dá para testar: espere o teste anterior terminar ou veja se ainda tem tentativas.',
}

const cases = (count: number) => (count === 1 ? '1 caso' : `${count} casos`)

const resolvedText = (result: NonNullable<ExerciseTest['result']>) =>
  `Resolveu ${result.targetsDone} de ${cases(result.targets)} e manteve ${result.controlsKept} de ${cases(result.controls)} que já funcionavam.`

const testStatus = (test: ExerciseTest) =>
  test.status === 'queued' || test.status === 'running'
    ? 'Rodando os casos…'
    : test.status === 'failed'
      ? 'O teste não terminou. Esta tentativa não conta.'
      : `Nota ${String(test.score ?? 0).replace('.', ',')}`

function TestCard({
  test,
  canDeliver,
  onDeliver,
}: {
  test: ExerciseTest
  canDeliver: boolean
  onDeliver: (testNo: number) => Promise<void>
}) {
  const [sending, setSending] = useState(false)
  const result = test.result
  return (
    <li className="c-test">
      <div className="c-test-head">
        <b>Teste {test.testNo}</b>
        <span className="c-muted">
          +{test.linesAdded} −{test.linesRemoved} linhas
        </span>
        <span className={`c-chip ${test.delivered ? 'done' : test.status === 'failed' ? 'failed' : ''}`}>
          {test.delivered ? 'Entregue' : testStatus(test)}
        </span>
      </div>
      {result && test.status === 'done' ? (
        <>
          <p className="c-muted">{resolvedText(result)}</p>
          <ul className="c-case-results">
            {result.cases.map((item) => (
              <li key={item.caseId}>
                <b>{item.label}</b>: {item.outcomeLabel}
                {item.reasons[0] ? <span className="c-muted"> · {item.reasons[0]}</span> : null}
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {canDeliver && test.status === 'done' ? (
        <div className="c-actions">
          <button
            type="button"
            className="e-btn"
            disabled={sending}
            onClick={async () => {
              setSending(true)
              await onDeliver(test.testNo).catch(() => undefined)
              setSending(false)
            }}
          >
            {sending ? 'Entregando…' : 'Entregar este teste'}
          </button>
        </div>
      ) : null}
    </li>
  )
}

export function ExercisePanel({
  token,
  exercise,
  onChange,
}: {
  token: string
  exercise: Exercise
  onChange: () => Promise<void>
}) {
  const [content, setContent] = useState(exercise.content)
  const [sending, setSending] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const running = exercise.tests.some((test) => test.status === 'queued' || test.status === 'running')
  const delivered = exercise.delivered !== null

  if (delivered) {
    return (
      <section className="c-card">
        <h2>Exercício entregue</h2>
        <p className="c-muted">
          Você entregou o teste {exercise.delivered}. O time vai avaliar e avisa você do próximo passo.
        </p>
      </section>
    )
  }

  return (
    <section className="c-card" aria-label={exercise.title}>
      <p className="c-eyebrow">Última parte</p>
      <h2>{exercise.title}</h2>
      <p>{exercise.instructions}</p>
      <div className="c-brief">
        <h3>O que a IA tem que passar a fazer</h3>
        <p>{exercise.objective}</p>
      </div>
      <h3>Casos que o teste vai rodar</h3>
      <ul className="c-cases">
        {exercise.cases.map((item) => (
          <li key={item.id} className="c-case">
            <p>
              <b>{item.label}</b>{' '}
              <span className="c-muted">
                {item.kind === 'target' ? '· a IA errou aqui' : '· a IA já acertava aqui'}
              </span>
            </p>
            <ol className="c-lines">
              {item.history.map((turn) => (
                <li key={`${item.id}-${turn.speaker}-${turn.text}`}>
                  <b>{turn.speaker === 'lead' ? 'Escola' : 'IA'}</b> {turn.text}
                </li>
              ))}
              <li>
                <b>IA</b> {item.reference}
              </li>
            </ol>
            {item.wrong ? <p className="c-muted">O problema: {item.wrong}</p> : null}
          </li>
        ))}
      </ul>
      <label className="c-editor">
        <span>{exercise.sectionTitle ? `Parte do roteiro: ${exercise.sectionTitle}` : 'Roteiro da IA'}</span>
        <textarea
          value={content}
          onChange={(event) => setContent(event.target.value)}
          rows={Math.min(24, Math.max(8, content.split('\n').length + 2))}
          spellCheck
          disabled={running || exercise.testsLeft === 0}
        />
      </label>
      <p className="c-muted">
        Você tem {exercise.testsLeft === 1 ? '1 teste' : `${exercise.testsLeft} testes`}. Cada teste roda os
        casos duas vezes. Mudanças curtas valem mais. Depois, escolha um teste para entregar.
      </p>
      {failure ? (
        <p className="c-alert" role="alert">
          {failure}
        </p>
      ) : null}
      <div className="c-actions">
        <button
          type="button"
          className="e-btn e-btn-primary e-btn-lg"
          disabled={sending || running || exercise.testsLeft === 0}
          onClick={async () => {
            setSending(true)
            setFailure(null)
            try {
              await trialApi.test(token, content)
              await onChange()
            } catch (error) {
              setFailure(
                (error instanceof TrialRequestError && testFailures[error.code]) ||
                  'O teste não começou. Tente de novo.',
              )
            } finally {
              setSending(false)
            }
          }}
        >
          {running ? 'Testando…' : sending ? 'Enviando…' : 'Testar esta versão'}
        </button>
        <button
          type="button"
          className="e-btn e-btn-lg"
          disabled={running}
          onClick={() => setContent(exercise.content)}
        >
          Voltar ao texto original
        </button>
      </div>
      {exercise.tests.length > 0 ? (
        <ol className="c-tests">
          {exercise.tests.map((test) => (
            <TestCard
              key={test.testNo}
              test={test}
              canDeliver
              onDeliver={async (testNo) => {
                await trialApi.deliver(token, testNo)
                await onChange()
              }}
            />
          ))}
        </ol>
      ) : null}
    </section>
  )
}
