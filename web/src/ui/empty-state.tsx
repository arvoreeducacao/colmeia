import type { Icon } from '@phosphor-icons/react'
import type { ReactNode } from 'react'

export function EmptyState({
  icon: IconComponent,
  title,
  text,
  action,
  look = 'page',
}: {
  icon: Icon
  title: string
  text?: string
  action?: ReactNode
  look?: 'page' | 'card'
}) {
  if (look === 'card') {
    return (
      <section className="e-card e-empty-card">
        <span className="e-empty-card-icon" aria-hidden="true">
          <IconComponent />
        </span>
        <h2 className="e-empty-card-title">{title}</h2>
        {text ? <p className="e-muted">{text}</p> : null}
        {action}
      </section>
    )
  }
  return (
    <div className="e-empty">
      <IconComponent className="e-empty-icon" aria-hidden="true" />
      <h2 className="e-h2">{title}</h2>
      {text ? <p className="e-muted">{text}</p> : null}
      {action}
    </div>
  )
}
