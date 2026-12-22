import {
  Check,
  CheckCircle,
  Microphone,
  MicrophoneSlash,
  Phone,
  PhoneDisconnect,
} from '@phosphor-icons/react'
import { type ReactNode, useCallback, useEffect, useState } from 'react'
import { type CallStep, type Overview, TrialRequestError, trialApi } from './api.js'
import { CallEnd } from './call-end.js'
import { CallEntry, MicrophoneCheck } from './call-entry.js'
import { clock, eraseCopy, type Stage, stageOf, startFailures } from './copy.js'
import { EraseData } from './erase-data.js'
import { ExerciseStage } from './exercise-panel.js'
import { useCall } from './use-call.js'
import { type MicrophoneCheckState, useMicrophone } from './use-microphone.js'

type Load =
  { state: 'loading' } | { state: 'gone' } | { state: 'error' } | { state: 'ready'; overview: Overview }

const REFRESH_MS = 4000

function Shell({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  return (
    <main className="c-page">
      <div className={`c-column${wide ? ' c-column-wide' : ''}`}>{children}</div>
    </main>
  )
}

export function StageHead({ overview, stage }: { overview: Overview; stage: Stage }) {
  const current = stage.kind === 'call' || stage.kind === 'blocked' ? stage.step.step : null
  const chips = [
    ...overview.steps.map((step) => ({
      label: `Ligação ${step.step}`,
      on: step.step === current,
      done: step.status === 'done' || step.status === 'processing',
    })),
    ...(overview.exercise ? [{ label: 'Corrigir a IA', on: stage.kind === 'exercise', done: false }] : []),
  ]
  return (
    <div className="c-stage-head">
      <p className="c-eyebrow">Processo seletivo · {overview.openingTitle}</p>
      <ol className="c-stages" aria-label="Etapas">
        {chips.map((chip) => (
          <li key={chip.label} className={chip.on ? 'on' : ''} aria-current={chip.on ? 'step' : undefined}>
            {chip.done ? <Check size={14} weight="bold" aria-label="Feita:" /> : null}
            {chip.label}
          </li>
        ))}
      </ol>
    </div>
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

function CallStage({
  token,
  overview,
  step,
  microphone,
  onActive,
  onDone,
}: {
  token: string
  overview: Overview
  step: CallStep
  microphone: MicrophoneCheckState
  onActive: (active: boolean) => void
  onDone: () => Promise<void>
}) {
  const call = useCall({
    token,
    step: step.step,
    onFinished: onDone,
  })
  const busy = call.phase === 'starting' || call.phase === 'finishing'
  const live = call.phase === 'live'
  const active = busy || live
  useEffect(() => {
    onActive(active)
    return () => onActive(false)
  }, [active, onActive])
  const previous = overview.steps[step.step - 2]
  const arrived = previous?.status === 'done' || previous?.status === 'processing'
  const firstName = step.personaName.split(' ')[0]
  return (
    <>
      {arrived && !active ? (
        <p className="c-arrived">
          <CheckCircle size={18} aria-hidden="true" /> A ligação {step.step - 1} chegou para o time.
        </p>
      ) : null}
      <header className="c-head">
        <h1>
          Ligação {step.step} de {overview.steps.length}: {step.title}
        </h1>
      </header>
      <section className="c-card c-call" aria-label={`Ligação: ${step.title}`}>
        <header className="c-call-head">
          <div className="c-person">
            <span className="c-avatar" aria-hidden="true">
              {step.personaName.slice(0, 1)}
            </span>
            <div>
              <h2>
                {step.personaName}, {step.personaRole}
              </h2>
              <p className="c-muted">{step.schoolName}</p>
            </div>
          </div>
          {live && call.startedAt ? (
            <div className="c-recording">
              <span>
                <i aria-hidden="true" /> Gravando
              </span>
              <Elapsed since={call.startedAt} limit={overview.maxCallSeconds} />
            </div>
          ) : null}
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
        {active ? null : <MicrophoneCheck microphone={microphone} />}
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
              disabled={busy || microphone.state !== 'ready'}
              onClick={() => void call.start()}
            >
              <Phone size={18} />
              {call.phase === 'starting'
                ? 'Chamando…'
                : call.phase === 'finishing'
                  ? 'Entregando a ligação…'
                  : step.status === 'retry_available'
                    ? 'Ligar de novo'
                    : `Ligar para ${firstName}`}
            </button>
          )}
        </div>
        {active ? null : (
          <p className="c-muted">
            {step.status === 'retry_available'
              ? 'A ligação anterior caiu no começo. Você pode ligar de novo uma vez.'
              : `Até ${Math.round(overview.maxCallSeconds / 60)} minutos e uma tentativa. Se a ligação cair no começo, você pode ligar de novo uma vez.`}
          </p>
        )}
      </section>
    </>
  )
}

function Notice({ title, text }: { title: string; text: string }) {
  return (
    <section className="c-card" role="status">
      <h1>{title}</h1>
      <p className="c-muted">{text}</p>
    </section>
  )
}

export function CallPage({ token }: { token: string }) {
  const [load, setLoad] = useState<Load>({ state: 'loading' })
  const [erased, setErased] = useState(false)
  const [calling, setCalling] = useState(false)

  const refresh = useCallback(async () => {
    try {
      setLoad({ state: 'ready', overview: await trialApi.overview(token) })
    } catch (error) {
      if (error instanceof TrialRequestError && error.status === 404) setLoad({ state: 'gone' })
      else setLoad((current) => (current.state === 'ready' ? current : { state: 'error' }))
    }
  }, [token])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const overview = load.state === 'ready' ? load.overview : null
  const stage = overview ? stageOf(overview) : null
  const microphone = useMicrophone(!calling && !erased && (stage?.kind === 'entry' || stage?.kind === 'call'))

  const waiting =
    !calling &&
    ((overview?.steps.some((step) => step.status === 'processing' || step.status === 'in_call') ||
      overview?.exercise?.tests.some((test) => test.status === 'queued' || test.status === 'running')) ??
      false)
  useEffect(() => {
    if (!waiting) return
    const timer = setInterval(() => void refresh(), REFRESH_MS)
    return () => clearInterval(timer)
  }, [refresh, waiting])

  if (erased) {
    return (
      <Shell>
        <Notice title={eraseCopy.doneTitle} text={eraseCopy.doneText} />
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
  if (!overview || !stage) {
    return (
      <Shell>
        {load.state === 'gone' ? (
          <>
            <Notice
              title="Este link não vale mais"
              text="O prazo acabou ou esta etapa já foi concluída. Se achar que é um engano, responda à mensagem que trouxe o link."
            />
            <EraseData token={token} onErased={() => setErased(true)} />
          </>
        ) : (
          <Notice title="A página não carregou" text="Confira a internet e recarregue a página." />
        )}
      </Shell>
    )
  }

  return (
    <Shell wide={stage.kind === 'exercise'}>
      {stage.kind === 'entry' || stage.kind === 'end' ? null : (
        <StageHead overview={overview} stage={stage} />
      )}
      {stage.kind === 'entry' ? (
        <CallEntry
          overview={overview}
          microphone={microphone}
          onConsent={async () => {
            await trialApi.consent(token)
            await refresh()
          }}
        />
      ) : stage.kind === 'call' ? (
        <CallStage
          key={stage.step.step}
          token={token}
          overview={overview}
          step={stage.step}
          microphone={microphone}
          onActive={setCalling}
          onDone={refresh}
        />
      ) : stage.kind === 'blocked' ? (
        <Notice
          title={`A ligação ${stage.step.step} ainda está aberta`}
          text="Ela pode estar em outra tela. Desligue por lá ou espere alguns minutos: esta página atualiza sozinha."
        />
      ) : stage.kind === 'exercise' && overview.exercise ? (
        <ExerciseStage token={token} exercise={overview.exercise} onChange={refresh} />
      ) : (
        <CallEnd overview={overview} />
      )}
      {overview.consented && !calling ? <EraseData token={token} onErased={() => setErased(true)} /> : null}
    </Shell>
  )
}
