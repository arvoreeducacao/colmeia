import { CheckCircle, XCircle } from '@phosphor-icons/react'
import type { Overview } from './api.js'
import { doneTitle, duration } from './copy.js'

export function CallEnd({ overview }: { overview: Overview }) {
  return (
    <>
      <header className="c-head c-head-entry">
        <p className="c-eyebrow">Processo seletivo · {overview.openingTitle}</p>
        <h1>{doneTitle(overview)}</h1>
        <p className="c-lead">
          O time vai avaliar e avisa você do próximo passo pela mesma conversa. Obrigado pelo tempo. Você pode
          fechar esta página.
        </p>
      </header>
      <section className="c-card" aria-label="O que você fez">
        <ol className="c-plan">
          {overview.steps.map((step) => {
            const failed = step.status === 'failed'
            const Icon = failed ? XCircle : CheckCircle
            return (
              <li key={step.step}>
                <Icon className={`c-plan-icon${failed ? ' failed' : ''}`} size={20} aria-hidden="true" />
                <span className="c-plan-text">
                  <b>
                    Ligação {step.step}: {step.title}
                  </b>
                </span>
                <span className="c-muted c-plan-minutes">
                  {failed ? 'Não aconteceu' : step.durationSeconds ? duration(step.durationSeconds) : ''}
                </span>
              </li>
            )
          })}
          {overview.exercise ? (
            <li>
              <CheckCircle className="c-plan-icon" size={20} aria-hidden="true" />
              <span className="c-plan-text">
                <b>Corrigir a IA</b>
              </span>
              <span className="c-muted c-plan-minutes">Entregue</span>
            </li>
          ) : null}
        </ol>
      </section>
    </>
  )
}
