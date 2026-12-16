import { ArrowUp, Command, KeyReturn } from '@phosphor-icons/react'
import { type FormEvent, type KeyboardEvent, useEffect, useId, useLayoutEffect, useRef } from 'react'
import { messages } from './messages.js'

const growsByItself = () => typeof CSS !== 'undefined' && CSS.supports?.('field-sizing', 'content') === true

const useSafeLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect

export function Composer({
  value,
  onChange,
  onSubmit,
  label,
  sendLabel,
  placeholder,
  hint = messages.composer.hint,
  minLength = 1,
  maxLength,
  busy = false,
  locked = false,
  autoFocus = false,
  className,
}: {
  value: string
  onChange: (value: string) => void
  onSubmit: () => void
  label: string
  sendLabel: string
  placeholder?: string
  hint?: string
  minLength?: number
  maxLength?: number
  busy?: boolean
  locked?: boolean
  autoFocus?: boolean
  className?: string
}) {
  const inputId = useId()
  const hintId = useId()
  const input = useRef<HTMLTextAreaElement>(null)
  const ready = value.trim().length >= minLength
  useEffect(() => {
    if (autoFocus && !locked) input.current?.focus()
  }, [autoFocus, locked])
  useSafeLayoutEffect(() => {
    const field = input.current
    if (!field || growsByItself()) return
    field.style.height = 'auto'
    field.style.height = `${field.scrollHeight}px`
  }, [value])
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (ready && !busy && !locked) onSubmit()
  }
  const keyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) submit(event)
  }
  const names = ['e-composer', locked ? 'is-locked' : '', className ?? '']
  return (
    <form className={names.filter(Boolean).join(' ')} onSubmit={submit}>
      <label htmlFor={inputId} className="e-visually-hidden">
        {label}
      </label>
      <textarea
        ref={input}
        id={inputId}
        className="e-composer-text"
        rows={3}
        maxLength={maxLength}
        placeholder={placeholder}
        aria-describedby={locked ? undefined : hintId}
        readOnly={locked || busy}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={keyDown}
      />
      {locked ? null : (
        <div className="e-composer-foot">
          <span id={hintId} className="e-composer-hint">
            <kbd className="e-kbd">
              <Command aria-hidden="true" />
              <KeyReturn aria-hidden="true" />
            </kbd>
            {hint}
          </span>
          <button type="submit" className="e-composer-send" aria-label={sendLabel} disabled={!ready || busy}>
            <ArrowUp aria-hidden="true" weight="bold" />
          </button>
        </div>
      )}
    </form>
  )
}
