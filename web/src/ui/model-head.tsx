import type { ReactNode } from 'react'

export function ModelHead({
  eyebrow,
  title,
  summary,
  actions,
}: {
  eyebrow?: ReactNode
  title: ReactNode
  summary?: ReactNode
  actions?: ReactNode
}) {
  return (
    <header className="e-model-head">
      {eyebrow ? <p className="e-model-eyebrow">{eyebrow}</p> : null}
      <h2 className="e-model-title">{title}</h2>
      {summary || actions ? (
        <div className="e-model-row">
          {summary ? <p className="e-model-summary">{summary}</p> : <span />}
          {actions ? <div className="e-model-actions">{actions}</div> : null}
        </div>
      ) : null}
    </header>
  )
}
