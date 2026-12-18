import { type KeyboardEvent, useEffect, useState } from 'react'
import { FieldLabel, FieldNotes, type FieldProps, useFieldIds } from './field.js'
import { type InputSize, inputClass } from './input.js'

const dayMinutes = 24 * 60

export function parseDuration(text: string): number | null {
  const value = text.trim().toLowerCase()
  if (value === '') return 0
  const decimal = value.match(/^(\d{1,2})(?:[.,](\d{1,2}))?\s*h?$/)
  if (decimal) {
    const minutes = Math.round(Number(`${decimal[1]}.${decimal[2] ?? '0'}`) * 60)
    return minutes <= dayMinutes ? minutes : null
  }
  const onlyMinutes = value.match(/^(\d{1,4})\s*min$/)
  if (onlyMinutes) {
    const minutes = Number(onlyMinutes[1])
    return minutes <= dayMinutes ? minutes : null
  }
  const clock = value.match(/^(\d{1,2})\s*(?::|h)\s*(\d{1,2})\s*(?:min)?$/)
  if (!clock) return null
  const minutes = Number(clock[2])
  if (minutes > 59) return null
  const total = Number(clock[1]) * 60 + minutes
  return total <= dayMinutes ? total : null
}

export function durationText(minutes: number): string {
  if (minutes <= 0) return ''
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  if (hours === 0) return `${rest} min`
  return rest === 0 ? `${hours} h` : `${hours} h ${String(rest).padStart(2, '0')}`
}

export function stepDuration(minutes: number | null, delta: number): number {
  return Math.min(dayMinutes, Math.max(0, (minutes ?? 0) + delta))
}

export type DurationInputProps = FieldProps & {
  value: string
  onChange: (value: string) => void
  emptyText: string
  invalid?: boolean
  step?: number
  name?: string
  disabled?: boolean
  size?: InputSize
  className?: string
}

export function DurationInput({
  value,
  onChange,
  emptyText,
  invalid,
  step = 30,
  name,
  disabled,
  size = 'md',
  className,
  ...field
}: DurationInputProps) {
  const ids = useFieldIds(field)
  const [text, setText] = useState(value)
  useEffect(() => {
    setText(value)
  }, [value])
  const commit = (next: string) => {
    setText(next)
    onChange(next)
  }
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
    event.preventDefault()
    commit(durationText(stepDuration(parseDuration(text), event.key === 'ArrowUp' ? step : -step)))
  }
  return (
    <div className={['e-field', 'e-duration-field', className].filter(Boolean).join(' ')}>
      <FieldLabel ids={ids} label={field.label} hideLabel={field.hideLabel} />
      <input
        id={ids.controlId}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        placeholder={emptyText}
        maxLength={10}
        name={name}
        disabled={disabled}
        value={text}
        aria-label={field['aria-label']}
        aria-labelledby={field.label ? undefined : ids.labelledBy}
        aria-describedby={ids.describedBy}
        aria-invalid={field.error || invalid ? true : undefined}
        className={inputClass(size, 'e-num e-duration-input')}
        onChange={(event) => commit(event.target.value)}
        onBlur={() => {
          const parsed = parseDuration(text)
          if (parsed !== null) commit(durationText(parsed))
        }}
        onKeyDown={onKeyDown}
      />
      <FieldNotes ids={ids} hint={field.hint} error={field.error} />
    </div>
  )
}
