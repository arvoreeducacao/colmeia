import { X } from '@phosphor-icons/react'
import type { ReactNode } from 'react'
import { messages } from './messages.js'

export function FilterBar({
  label,
  count,
  filtering,
  onClear,
  className,
  children,
}: {
  label: string
  count: string
  filtering: boolean
  onClear: () => void
  className?: string
  children: ReactNode
}) {
  return (
    <fieldset className={className ? `e-toolbar ${className}` : 'e-toolbar'}>
      <legend className="e-visually-hidden">{label}</legend>
      {children}
      {filtering ? (
        <button type="button" className="e-toolbar-clear" onClick={onClear}>
          <X aria-hidden="true" />
          {messages.filters.clear}
        </button>
      ) : null}
      <span className="e-toolbar-count e-num" role="status">
        {count}
      </span>
    </fieldset>
  )
}
