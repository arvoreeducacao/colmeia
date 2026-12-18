import { type Icon, WarningCircle } from '@phosphor-icons/react'
import type { ReactNode } from 'react'
import { Button } from './button.js'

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
    <section className="e-empty">
      <span className="e-empty-icon" aria-hidden="true">
        <IconComponent />
      </span>
      <h2 className="e-empty-title">{title}</h2>
      {text ? <p className="e-empty-text">{text}</p> : null}
      {action ? <div className="e-empty-action">{action}</div> : null}
    </section>
  )
}

export function ErrorState({
  title,
  text,
  retry,
  onRetry,
  compact = false,
}: {
  title: string
  text?: string
  retry: string
  onRetry: () => void
  compact?: boolean
}) {
  return (
    <section className={compact ? 'e-empty e-error is-compact' : 'e-empty e-error'} role="alert">
      <span className="e-empty-icon e-error-icon" aria-hidden="true">
        <WarningCircle weight="fill" />
      </span>
      <h2 className="e-empty-title">{title}</h2>
      {text ? <p className="e-empty-text">{text}</p> : null}
      <div className="e-empty-action">
        <Button size="sm" onClick={onRetry}>
          {retry}
        </Button>
      </div>
    </section>
  )
}
