import { Microphone, MicrophoneSlash, Phone, PhoneDisconnect } from '@phosphor-icons/react'
import { type ReactNode, useCallback, useEffect, useState } from 'react'
import { type CallStep, type Overview, TrialRequestError, trialApi } from './api.js'
import { callCount, clock, deadline, eraseCopy, nextStep, startFailures, stepLabels } from './copy.js'
import { EraseData } from './erase-data.js'
import { ExercisePanel } from './exercise-panel.js'
import { useCall } from './use-call.js'

type Load =
  { state: 'loading' } | { state: 'gone' } | { state: 'error' } | { state: 'ready'; overview: Overview }

function Shell({ children }: { children: ReactNode }) {
  return (
    <main className="c-page">
      <div className="c-column">{children}</div>
    </main>
  )
}

function Elapsed({ since, limit }: { since: number; limit: number }) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(timer)
  }, [])
  const seconds = Math.floor((now - since) / 1000)
  return (
    <span className="c-clock" aria-live="off">
      {clock(seconds)} <span className="c-muted">de {clock(limit)}</span>
    </span>
  )
}

function LiveCall({
  token,
  step,
  limit,
  onDone,
}: {
  token: string
  step: CallStep
  limit: number
  onDone: () => void
}) {
  const call = useCall({ token, step: step.step, onFinished: onDone })
  const busy = call.phase === 'starting' || call.phase === 'finishing'
  const live = call.phase === 'live'
  return (
    <section className="c-card c-call" aria-label={`Ligação: ${step.title}`}>
      <header className="c-call-head">
        <div>
          <p className="c-eyebrow">Ligação {step.step}</p>
          <h2>{step.title}</h2>
          <p className="c-muted">
            {step.schoolName} · você vai falar com {step.personaName}, {step.personaRole}.
          </p>
        </div>
        {live && call.startedAt ? <Elapsed since={call.startedAt} limit={limit} /> : null}
      </header>
      <div className="c-brief">
        <h3>O que você sabe antes de ligar</h3>
        <ul>
          {step.briefing.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
        <h3>Seu objetivo</h3>
        <p>{step.objective}</p>
      </div>
      {live ? (
        <div className="c-live" aria-live="polite">
          <p className="c-status">
            <span className={`c-pulse${call.speaking ? ' on' : ''}`} aria-hidden="true" />
            {call.speaking ? `${step.personaName} está falando` : 'Sua vez de falar'}
          </p>
          <ol className="c-lines">
            {call.lines.slice(-6).map((line) => (
              <li key={line.id} className={line.speaker}>
                <b>{line.speaker === 'candidate' ? 'Você' : step.personaName}</b> {line.text}
              </li>
            ))}
          </ol>
        </div>
      ) : null}
      {call.failure ? (
        <p className="c-alert" role="alert">
          {startFailures[call.failure] ?? startFailures.connection}
        </p>
      ) : null}
      <div className="c-actions">
        {live ? (
          <>
            <button
              type="button"
              className="e-btn e-btn-lg"
              onClick={call.toggleMute}
              aria-pressed={call.muted}
            >
              {call.muted ? <MicrophoneSlash size={18} /> : <Microphone size={18} />}
              {call.muted ? 'Ligar o microfone' : 'Silenciar'}
            </button>
            <button type="button" className="e-btn e-btn-lg c-hang" onClick={() => void call.hangUp()}>
              <PhoneDisconnect size={18} /> Desligar
            </button>
          </>
        ) : (
          <button
            type="button"
            className="e-btn e-btn-primary e-btn-lg"
            disabled={busy}
            onClick={() => void call.start()}
          >
            <Phone size={18} />
            {call.phase === 'starting'
              ? 'Chamando…'
              : call.phase === 'finishing'
                ? 'Encerrando…'
                : step.status === 'retry_available'
                  ? 'Ligar de novo'
                  : 'Ligar agora'}
          </button>
        )}
      </div>
    </section>
  )
}

function StepList({ steps }: { steps: CallStep[] }) {
  return (
    <ol className="c-steps">
      {steps.map((step) => (
        <li key={step.step} className="c-step">
          <span className="c-step-n">{step.step}</span>
          <span className="c-step-title">{step.title}</span>
          <span className={`c-chip ${step.status}`}>{stepLabels[step.status]}</span>
        </li>
      ))}
    </ol>
  )
}

function Intro({ overview, onConsent }: { overview: Overview; onConsent: () => Promise<void> }) {
  const [sending, setSending] = useState(false)
  const [failed, setFailed] = useState(false)
  const minutes = Math.round(overview.maxCallSeconds / 60)
  return (
    <section className="c-card">
      <h2>Antes de começar</h2>
      <ul className="c-rules">
        <li>
          São {callCount(overview.steps.length)} com um contato de escola simulado por IA, de até {minutes}{' '}
          minutos cada. Fale como se fosse uma ligação de verdade.
        </li>
        <li>Use fone de ouvido e fique num lugar silencioso. O navegador vai pedir acesso ao microfone.</li>
        <li>Se a ligação cair no começo, você pode ligar de novo uma vez.</li>
        {overview.exercise ? (
          <li>
            Depois das ligações, há um exercício: corrigir uma parte do roteiro que uma IA de vendas segue.
          </li>
        ) : null}
        <li>
          A ligação é gravada e transcrita. Só o time de Gente e a liderança da vaga ouvem e leem, para
          avaliar esta etapa.
        </li>
      </ul>
      {failed ? (
        <p className="c-alert" role="alert">
          Não conseguimos registrar o seu aceite. Tente de novo.
        </p>
      ) : null}
      <div className="c-actions">
        <button
          type="button"
          className="e-btn e-btn-primary e-btn-lg"
          disabled={sending}
          onClick={async () => {
            setSending(true)
            setFailed(false)
            await onConsent().catch(() => setFailed(true))
            setSending(false)
          }}
        >
          {sending ? 'Registrando…' : 'Concordo e quero começar'}
        </button>
      </div>
    </section>
  )
}

export function CallPage({ token }: { token: string }) {
  const [load, setLoad] = useState<Load>({ state: 'loading' })
  const [erased, setErased] = useState(false)

  const refresh = useCallback(async () => {
    try {
      setLoad({ state: 'ready', overview: await trialApi.overview(token) })
    } catch (error) {
      setLoad({ state: error instanceof TrialRequestError && error.status === 404 ? 'gone' : 'error' })
    }
  }, [token])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const overview = load.state === 'ready' ? load.overview : null
  const waiting =
    (overview?.steps.some((step) => step.status === 'processing') ||
      overview?.exercise?.tests.some((test) => test.status === 'queued' || test.status === 'running')) ??
    false
  useEffect(() => {
    if (!waiting) return
    const timer = setInterval(() => void refresh(), 8000)
    return () => clearInterval(timer)
  }, [refresh, waiting])

  if (erased) {
    return (
      <Shell>
        <section className="c-card" role="status">
          <h1>{eraseCopy.doneTitle}</h1>
          <p className="c-muted">{eraseCopy.doneText}</p>
        </section>
      </Shell>
    )
  }
  if (load.state === 'loading') {
    return (
      <Shell>
        <p className="c-muted" aria-busy="true">
          Carregando…
        </p>
      </Shell>
    )
  }
  if (load.state !== 'ready' || !overview) {
    return (
      <Shell>
        <section className="c-card">
          <h1>{load.state === 'gone' ? 'Este link não vale mais' : 'A página não carregou'}</h1>
          <p className="c-muted">
            {load.state === 'gone'
              ? 'O prazo acabou ou esta etapa já foi concluída. Se achar que é um engano, responda à mensagem que trouxe o link.'
              : 'Confira a internet e recarregue a página.'}
          </p>
        </section>
        {load.state === 'gone' ? <EraseData token={token} onErased={() => setErased(true)} /> : null}
      </Shell>
    )
  }

  const next = nextStep(overview.steps)
  return (
    <Shell>
      <header className="c-head">
        <p className="c-eyebrow">{overview.openingTitle}</p>
        <h1>Oi, {overview.firstName}! Esta é a etapa de ligação simulada.</h1>
        <p className="c-muted">Faça até {deadline(overview.expiresAt)}.</p>
      </header>
      <StepList steps={overview.steps} />
      {overview.finished ? (
        <section className="c-card">
          <h2>Pronto, você terminou esta etapa</h2>
          <p className="c-muted">
            O time vai avaliar as ligações e avisa você do próximo passo pela mesma conversa.
          </p>
        </section>
      ) : !overview.consented ? (
        <Intro
          overview={overview}
          onConsent={async () => {
            await trialApi.consent(token)
            await refresh()
          }}
        />
      ) : next ? (
        <LiveCall
          key={next.step}
          token={token}
          step={next}
          limit={overview.maxCallSeconds}
          onDone={refresh}
        />
      ) : overview.exercise && overview.exercise.delivered === null ? (
        <ExercisePanel token={token} exercise={overview.exercise} onChange={refresh} />
      ) : (
        <section className="c-card">
          <h2>Recebemos a sua ligação</h2>
          <p className="c-muted" aria-live="polite">
            Estamos avaliando. Esta página atualiza sozinha em alguns instantes.
          </p>
        </section>
      )}
      {overview.consented ? <EraseData token={token} onErased={() => setErased(true)} /> : null}
    </Shell>
  )
}
