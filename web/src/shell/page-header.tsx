import { type ReactNode, useEffect } from 'react'
import { messages } from './messages.js'

export function pageTitle(title: string): string {
  return `${title} · ${messages.brand}`
}

export function PageHeader({
  title,
  meta,
  actions,
}: {
  title: string
  meta?: ReactNode
  actions?: ReactNode
}) {
  useEffect(() => {
    document.title = pageTitle(title)
  }, [title])
  return (
    <header className="e-top">
      <h1>{title}</h1>
      {meta ? <p className="e-top-meta">{meta}</p> : null}
      {actions ? <div className="e-top-actions">{actions}</div> : null}
    </header>
  )
}
