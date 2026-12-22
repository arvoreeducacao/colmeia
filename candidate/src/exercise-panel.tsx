import { ArrowCounterClockwise, Copy, Laptop, Play } from '@phosphor-icons/react'
import { useEffect, useState } from 'react'
import { AlertDialog } from '../../web/src/ui/alert-dialog.js'
import { type Exercise, type ExerciseCase, type ExerciseTest, TrialRequestError, trialApi } from './api.js'

const testFailures: Record<string, string> = {
  invalid_input: 'O texto está igual ao original. Mude alguma coisa antes de testar.',
  invalid_state:
    'Agora não dá para testar: espere o teste anterior terminar ou veja se ainda tem tentativas.',
}

const cases = (count: number) => (count === 1 ? '1 caso' : `${count} casos`)

const resolvedText = (result: NonNullable<ExerciseTest['result']>) =>
  `Resolveu ${result.targetsDone} de ${cases(result.targets)} e manteve ${result.controlsKept} de ${cases(result.controls)} que já funcionavam.`

const grade = (score: number | null) => String(score ?? 0).replace('.', ',')

export const testsLeftText = (left: number) =>
  left === 0 ? 'Você já usou os testes.' : left === 1 ? '1 teste restante.' : `${left} testes restantes.`

export const progressText = (test: ExerciseTest, total: number) =>
  `Testando: ${Math.min(test.casesDone, total)} de ${total} conversas`

export const isRunning = (test: ExerciseTest) => test.status === 'queued' || test.status === 'running'

export const looksLikePhone = () =>
  window.matchMedia('(pointer: coarse)').matches && Math.min(window.screen.width, window.screen.height) < 600

function useDraft(token: string, original: string) {
  const key = `exercise-draft:${token.slice(-12)}`
  const [draft, setDraft] = useState(() => {
    try {
      return window.sessionStorage.getItem(key) ?? original
    } catch {
      return original
    }
  })
  useEffect(() => {
    try {
      window.sessionStorage.setItem(key, draft)
    } catch {
      return
    }
  }, [draft, key])
  return [draft, setDraft] as const
}

function Conversation({ item }: { item: ExerciseCase }) {
  const wrong = item.kind === 'target'
  return (
    <div className="c-chat">
      {item.history.map((turn) => (
        <p key={`${turn.speaker}-${turn.text}`} className={`c-bubble ${turn.speaker}`}>
          <b>{turn.speaker === 'lead' ? 'Escola' : 'IA'}</b>
          {turn.text}
        </p>
      ))}
      <p className={`c-bubble ai${wrong ? ' wrong' : ''}`}>
        <b>IA</b>
        {item.reference}
      </p>
      {wrong ? <span className="c-wrong">Aqui ela errou</span> : null}
      {item.wrong ? <p className="c-muted">{item.wrong}</p> : null}
    </div>
  )
}

function Conversations({ exercise }: { exercise: Exercise }) {
  const targets = exercise.cases.filter((item) => item.kind === 'target')
  const kept = exercise.cases.filter((item) => item.kind === 'control')
  return (
    <section className="c-card">
      <h2>{targets.length === 1 ? 'A conversa em que ela errou' : 'As conversas em que ela errou'}</h2>
      <p className="c-muted">Escolas inventadas.</p>
      {targets.map((item) => (
        <div key={item.id} className="c-case-talk">
          <h3>{item.label}</h3>
          <Conversation item={item} />
        </div>
      ))}
      {kept.length > 0 ? (
        <details className="c-kept">
          <summary>
            {kept.length === 1
              ? 'Ver a conversa em que ela já acertava'
              : `Ver as ${kept.length} conversas em que ela já acertava`}
          </summary>
          <p className="c-muted">O teste também confere se ela continua acertando aqui.</p>
          {kept.map((item) => (
            <div key={item.id} className="c-case-talk">
              <h3>{item.label}</h3>
              <Conversation item={item} />
            </div>
          ))}
        </details>
      ) : null}
    </section>
  )
}

export function TestResult({
  tests,
  shown,
  onShow,
}: {
  tests: readonly ExerciseTest[]
  shown: ExerciseTest
  onShow: (testNo: number) => void
}) {
  const result = shown.result
  return (
    <section className="c-card" aria-label="Resultado dos testes">
      <h2>O que a IA respondeu no teste {shown.testNo}</h2>
      {tests.length > 1 ? (
        <fieldset className="c-test-tabs" aria-label="Escolha o teste">
          {tests.map((test) => (
            <button
              key={test.testNo}
              type="button"
              aria-pressed={test.testNo === shown.testNo}
              onClick={() => onShow(test.testNo)}
            >
              Teste {test.testNo} · nota {grade(test.score)}
            </button>
          ))}
        </fieldset>
      ) : null}
      {result ? (
        <>
          <p>
            <b>Nota {grade(shown.score)}.</b> {resolvedText(result)}{' '}
            <span className="c-muted">
              Você mudou{' '}
              {shown.linesAdded + shown.linesRemoved === 1
                ? '1 linha'
                : `${shown.linesAdded + shown.linesRemoved} linhas`}
              .
            </span>
          </p>
          <ul className="c-replies">
            {result.cases.map((item) => (
              <li key={item.caseId}>
                <p>
                  <b>{item.label}</b> <span className="c-muted">· {item.outcomeLabel}</span>
                </p>
                <p className="c-bubble ai">{item.reply ?? 'A IA não respondeu nesta conversa.'}</p>
                {item.reasons[0] ? <p className="c-muted">{item.reasons[0]}</p> : null}
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  )
}

function DeliverBar({
  chosen,
  busy,
  onDeliver,
}: {
  chosen: ExerciseTest | null
  busy: boolean
  onDeliver: (testNo: number) => Promise<void>
}) {
  const [asking, setAsking] = useState(false)
  const [sending, setSending] = useState(false)
  const [failed, setFailed] = useState(false)
  return (
    <section className="c-card c-deliver" aria-label="Entrega">
      <p className="c-muted">
        {chosen
          ? `Você entrega a versão do teste ${chosen.testNo}, e depois não dá para mudar.`
          : 'Teste pelo menos uma vez antes de entregar.'}
      </p>
      <button
        type="button"
        className="e-btn e-btn-primary e-btn-lg"
        disabled={!chosen || busy}
        onClick={() => setAsking(true)}
      >
        Entregar
      </button>
      <AlertDialog
        open={asking}
        onOpenChange={(open) => {
          setAsking(open)
          setFailed(false)
        }}
        title="Entregar o exercício?"
        text={`Você entrega as instruções do teste ${chosen?.testNo ?? 1}. Depois de entregar, não dá para mudar.`}
        confirmLabel={sending ? 'Entregando…' : 'Entregar'}
        cancelLabel="Voltar"
        busy={sending}
        error={failed ? 'Não conseguimos entregar agora. Tente de novo.' : null}
        onConfirm={() => {
          if (!chosen) return
          setSending(true)
          setFailed(false)
          onDeliver(chosen.testNo)
            .catch(() => setFailed(true))
            .finally(() => setSending(false))
        }}
      />
    </section>
  )
}

export function PhoneGate({ onContinue }: { onContinue: () => void }) {
  const [copied, setCopied] = useState(false)
  return (
    <section className="c-card">
      <Laptop size={28} aria-hidden="true" />
      <h1>Esta etapa é melhor no computador</h1>
      <p className="c-muted">
        Abra este mesmo link no computador para corrigir a IA. As ligações que você já fez estão guardadas.
      </p>
      <div className="c-actions">
        <button
          type="button"
          className="e-btn e-btn-primary e-btn-lg"
          onClick={() => {
            navigator.clipboard?.writeText(window.location.href).then(
              () => setCopied(true),
              () => setCopied(false),
            )
          }}
        >
          <Copy size={18} aria-hidden="true" />
          {copied ? 'Link copiado' : 'Copiar o link'}
        </button>
        <button type="button" className="e-btn e-btn-lg" onClick={onContinue}>
          Continuar no celular
        </button>
      </div>
    </section>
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
  const [draft, setDraft] = useDraft(token, exercise.content)
  const [sending, setSending] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [picked, setPicked] = useState<number | null>(null)
  const running = exercise.tests.find(isRunning) ?? null
  const finished = exercise.tests.filter((test) => test.status === 'done')
  const shown = finished.find((test) => test.testNo === picked) ?? finished.at(-1) ?? null
  const lastFailed = !running && exercise.tests.at(-1)?.status === 'failed'
  const locked = running !== null || sending || exercise.testsLeft === 0

  const test = async () => {
    setSending(true)
    setFailure(null)
    try {
      await trialApi.test(token, draft)
      setPicked(null)
      await onChange()
    } catch (error) {
      setFailure(
        (error instanceof TrialRequestError && testFailures[error.code]) ||
          'O teste não começou. Tente de novo.',
      )
    } finally {
      setSending(false)
    }
  }

  return (
    <>
      <header className="c-head c-head-entry">
        <h1>Última etapa: ajude a IA a acertar.</h1>
        <p className="c-lead">
          Uma IA conversa com as escolas seguindo um texto de instruções. Na conversa abaixo, ela errou. Mude
          as instruções para ela acertar e teste antes de entregar. Mudanças curtas valem mais.
        </p>
      </header>
      <div className="c-exercise">
        <div className="c-exercise-side">
          <section className="c-card">
            <h2>O que a IA tem que fazer</h2>
            <p className="c-goal">{exercise.objective}</p>
            <p className="c-muted">{exercise.instructions}</p>
          </section>
          <Conversations exercise={exercise} />
        </div>
        <div className="c-exercise-side">
          <section className="c-card">
            <h2 id="exercise-text">
              {exercise.sectionTitle
                ? `As instruções da IA · trecho “${exercise.sectionTitle}”`
                : 'As instruções da IA'}
            </h2>
            <p className="c-muted">
              {exercise.sectionTitle
                ? 'Mude o que quiser neste trecho. O resto das instruções fica como está.'
                : 'Mude o que quiser no texto.'}
            </p>
            <div className="c-editor">
              <textarea
                aria-labelledby="exercise-text"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                rows={Math.min(24, Math.max(8, draft.split('\n').length + 2))}
                spellCheck
                disabled={locked}
              />
            </div>
            {failure || lastFailed ? (
              <p className="c-alert" role="alert">
                {failure ?? 'O teste não terminou. Esta tentativa não conta.'}
              </p>
            ) : null}
            <div className="c-test-bar">
              <p className="c-muted" aria-live="polite">
                {running ? progressText(running, exercise.cases.length) : testsLeftText(exercise.testsLeft)}
              </p>
              <button
                type="button"
                className="e-btn e-btn-lg"
                disabled={locked || draft === exercise.content}
                onClick={() => setDraft(exercise.content)}
              >
                <ArrowCounterClockwise size={18} aria-hidden="true" />
                Texto original
              </button>
              <button
                type="button"
                className="e-btn e-btn-primary e-btn-lg"
                disabled={locked || !draft.trim()}
                onClick={() => void test()}
              >
                <Play size={18} weight="fill" aria-hidden="true" />
                {running ? 'Testando…' : 'Testar'}
              </button>
            </div>
          </section>
          {shown ? <TestResult tests={finished} shown={shown} onShow={setPicked} /> : null}
        </div>
      </div>
      <DeliverBar
        chosen={shown}
        busy={running !== null || sending}
        onDeliver={async (testNo) => {
          await trialApi.deliver(token, testNo)
          await onChange()
        }}
      />
    </>
  )
}

export function ExerciseStage(props: Parameters<typeof ExercisePanel>[0]) {
  const [gate, setGate] = useState(looksLikePhone)
  return gate ? <PhoneGate onContinue={() => setGate(false)} /> : <ExercisePanel {...props} />
}
