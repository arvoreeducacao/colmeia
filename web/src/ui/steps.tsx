import { Check } from '@phosphor-icons/react'
import type { ReactNode } from 'react'
import { messages } from './messages.js'

export type StepItem = {
  key: string
  title: string
  decision?: string | null
  content?: ReactNode
}

export type StepState = 'done' | 'current' | 'next'

export function stepStateOf(index: number, current: number): StepState {
  if (index < current) return 'done'
  return index === current ? 'current' : 'next'
}

export function Steps({
  steps,
  current,
  onEdit,
  label,
}: {
  steps: readonly StepItem[]
  current: number
  onEdit?: (index: number) => void
  label?: string
}) {
  return (
    <ol className="e-steps" aria-label={label}>
      {steps.map((step, index) => {
        const state = stepStateOf(index, current)
        return (
          <li
            key={step.key}
            className={`e-step is-${state}`}
            aria-current={state === 'current' ? 'step' : undefined}
          >
            <span className="e-step-marker" aria-hidden="true">
              {state === 'done' ? <Check weight="bold" /> : index + 1}
            </span>
            <div className="e-step-body">
              <div className="e-step-head">
                <h3 className="e-step-title">
                  {step.title}
                  <span className="e-visually-hidden">, {messages.steps.state[state]}</span>
                </h3>
                {state === 'done' && onEdit ? (
                  <button type="button" className="e-step-edit" onClick={() => onEdit(index)}>
                    {messages.steps.edit}
                    <span className="e-visually-hidden"> {step.title}</span>
                  </button>
                ) : null}
              </div>
              {state === 'done' && step.decision ? <p className="e-step-decision">{step.decision}</p> : null}
              {state === 'current' && step.content ? (
                <div className="e-step-content">{step.content}</div>
              ) : null}
            </div>
          </li>
        )
      })}
    </ol>
  )
}
