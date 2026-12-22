import { ArrowRight, Microphone } from '@phosphor-icons/react'
import { useState } from 'react'
import { Checkbox } from '../../web/src/ui/checkbox.js'
import type { Overview } from './api.js'
import { deadline, microphoneText, startTitle } from './copy.js'
import { LEVEL_BARS, type MicrophoneCheckState } from './use-microphone.js'

const READING_MINUTES = 2
const EXERCISE_MINUTES = 25

export type EntryStep = { title: string; detail: string; minutes: number }

export function entrySteps(overview: Overview): EntryStep[] {
  return [
    ...(overview.pitch
      ? [
          {
            title: 'Leia sobre o que você vende',
            detail: 'Logo abaixo, em um parágrafo.',
            minutes: READING_MINUTES,
          },
        ]
      : []),
    ...overview.steps.map((step) => ({
      title: `Ligação ${step.step}: ${step.title}`,
      detail: `Quem atende: ${step.personaName}, ${step.personaRole}.`,
      minutes: step.estimatedMinutes,
    })),
    ...(overview.exercise
      ? [
          {
            title: 'Corrigir a IA, no computador',
            detail: 'Você muda as instruções de uma IA até ela acertar uma conversa.',
            minutes: EXERCISE_MINUTES,
          },
        ]
      : []),
  ]
}

export function MicrophoneCheck({ microphone }: { microphone: MicrophoneCheckState }) {
  const { state, level, retry } = microphone
  const blocked = state === 'denied' || state === 'missing' || state === 'failed'
  return (
    <div className={`c-mic ${state}`}>
      <Microphone size={18} aria-hidden="true" />
      <span className="c-mic-name">Microfone</span>
      {state === 'ready' ? (
        <span className="c-mic-level" aria-hidden="true">
          {Array.from({ length: LEVEL_BARS }, (_, index) => index + 1).map((bar) => (
            <i key={bar} className={bar <= level ? 'on' : ''} style={{ height: 3 + bar * 2 }} />
          ))}
        </span>
      ) : null}
      <span className="c-mic-state" aria-live="polite">
        {microphoneText[state]}
      </span>
      {blocked ? (
        <button type="button" className="e-btn e-btn-sm" onClick={retry}>
          Testar de novo
        </button>
      ) : null}
    </div>
  )
}

export function CallEntry({
  overview,
  microphone,
  onConsent,
}: {
  overview: Overview
  microphone: MicrophoneCheckState
  onConsent: () => Promise<void>
}) {
  const [accepted, setAccepted] = useState(false)
  const [sending, setSending] = useState(false)
  const [failed, setFailed] = useState(false)
  const steps = entrySteps(overview)
  return (
    <>
      <header className="c-head c-head-entry">
        <p className="c-eyebrow">Processo seletivo · {overview.openingTitle}</p>
        <h1>{startTitle(overview)}</h1>
        <p className="c-lead">
          Você liga para uma escola que não existe. Quem atende é uma inteligência artificial que fala e reage
          como as pessoas que o nosso time encontra todo dia. Não precisa de experiência com escolas.
        </p>
      </header>
      <section className="c-card" aria-label="O que vai acontecer">
        <ol className="c-plan">
          {steps.map((step, index) => (
            <li key={step.title}>
              <span className="c-step-n">{index + 1}</span>
              <span className="c-plan-text">
                <b>{step.title}</b>
                <span className="c-muted">{step.detail}</span>
              </span>
              <span className="c-muted c-plan-minutes">{step.minutes} min</span>
            </li>
          ))}
        </ol>
      </section>
      {overview.pitch ? (
        <section className="c-card">
          <h2>O que você vende</h2>
          <p className="c-pitch">{overview.pitch}</p>
        </section>
      ) : null}
      <section className="c-card">
        <h2>Antes de começar</h2>
        <Checkbox checked={accepted} onChange={setAccepted} disabled={sending}>
          {overview.exercise
            ? 'Aceito que as ligações e o exercício sejam gravados, transcritos e avaliados.'
            : 'Aceito que as ligações sejam gravadas, transcritas e avaliadas.'}{' '}
          Só o time de Gente e a liderança da vaga ouvem e leem.
        </Checkbox>
        <MicrophoneCheck microphone={microphone} />
        <p className="c-muted">Use fone de ouvido e fique num lugar silencioso.</p>
      </section>
      {failed ? (
        <p className="c-alert" role="alert">
          Não conseguimos registrar o seu aceite. Tente de novo.
        </p>
      ) : null}
      <div className="c-start">
        <button
          type="button"
          className="e-btn e-btn-primary e-btn-lg"
          disabled={!accepted || microphone.state !== 'ready' || sending}
          onClick={async () => {
            setSending(true)
            setFailed(false)
            await onConsent().catch(() => setFailed(true))
            setSending(false)
          }}
        >
          {sending ? 'Abrindo…' : 'Ir para a ligação 1'}
          <ArrowRight size={18} aria-hidden="true" />
        </button>
        <p className="c-muted">Vale até {deadline(overview.expiresAt)}. Uma tentativa por ligação.</p>
      </div>
    </>
  )
}
