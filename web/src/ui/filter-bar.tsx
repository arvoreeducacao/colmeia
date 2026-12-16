import { X } from '@phosphor-icons/react'
import { type ReactNode, useRef } from 'react'
import { messages } from './messages.js'

const firstFilter = 'input, select, textarea, button, [role="combobox"]'

export function focusFirstFilter(bar: Pick<HTMLFieldSetElement, 'querySelector'> | null) {
  bar?.querySelector<HTMLElement>(firstFilter)?.focus()
}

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
  const bar = useRef<HTMLFieldSetElement>(null)
  const clear = () => {
    onClear()
    focusFirstFilter(bar.current)
  }
  return (
    <fieldset ref={bar} className={className ? `e-toolbar ${className}` : 'e-toolbar'}>
      <legend className="e-visually-hidden">{label}</legend>
      {children}
      {filtering ? (
        <button type="button" className="e-toolbar-clear" onClick={clear}>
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
