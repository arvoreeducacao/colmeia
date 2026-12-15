import type { Icon } from '@phosphor-icons/react'
import type { ReactNode } from 'react'

export function EmptyState({
  icon: IconComponent,
  title,
  text,
  action,
}: {
  icon: Icon
  title: string
  text?: string
  action?: ReactNode
}) {
  return (
    <div className="e-empty">
      <IconComponent className="e-empty-icon" aria-hidden="true" />
      <h2 className="e-h2">{title}</h2>
      {text ? <p className="e-muted">{text}</p> : null}
      {action}
    </div>
  )
}
