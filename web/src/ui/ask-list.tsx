import { Children, type ReactNode } from 'react'
import { AiMark } from './ai.js'
import { type Status, StatusDot } from './status-dot.js'

export function AskSection({
  id,
  title,
  meta,
  children,
}: {
  id: string
  title: string
  meta: string
  children?: ReactNode
}) {
  return (
    <section className="e-asks" aria-labelledby={id}>
      <header className="e-asks-head">
        <h2 className="e-asks-title" id={id} aria-live="polite">
          {title}
        </h2>
        <p className="e-asks-meta">
          <AiMark />
          {meta}
        </p>
      </header>
      {children}
    </section>
  )
}

export function AskRow({
  status = 'warn',
  title,
  text,
  detail,
  actions,
  leaving = false,
  children,
}: {
  status?: Status
  title: string
  text?: string | null
  detail?: ReactNode
  actions?: ReactNode
  leaving?: boolean
  children?: ReactNode
}) {
  return (
    <li className={leaving ? 'e-ask is-leaving' : 'e-ask'} aria-hidden={leaving ? true : undefined}>
      <StatusDot status={status} />
      <div className="e-ask-body">
        <h3 className="e-ask-title">{title}</h3>
        {text ? <p className="e-ask-text">{text}</p> : null}
      </div>
      <div className="e-ask-detail">{detail}</div>
      <div className="e-ask-actions">{actions}</div>
      {Children.toArray(children).length > 0 ? <div className="e-ask-more">{children}</div> : null}
    </li>
  )
}

export function AskLine({ fresh = false, children }: { fresh?: boolean; children: ReactNode }) {
  return (
    <li className={fresh ? 'e-ask is-quiet e-fresh' : 'e-ask is-quiet'}>
      <p className="e-ask-line" role="status">
        {children}
      </p>
    </li>
  )
}
