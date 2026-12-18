import { type KeyboardEvent, useEffect, useState } from 'react'
import { FieldLabel, FieldNotes, type FieldProps, useFieldIds } from './field.js'
import { type InputSize, inputClass } from './input.js'

const dayMinutes = 24 * 60

export function maskTime(text: string): string {
  const digits = text.replace(/\D/g, '').slice(0, 4)
  return digits.length > 2 ? `${digits.slice(0, 2)}:${digits.slice(2)}` : digits
}

export function parseTime(text: string): string | null {
  const digits = text.replace(/\D/g, '')
  if (digits.length < 3 || digits.length > 4) return null
  const padded = digits.padStart(4, '0')
  const hour = Number(padded.slice(0, 2))
  const minute = Number(padded.slice(2))
  if (hour > 23 || minute > 59) return null
  return `${padded.slice(0, 2)}:${padded.slice(2)}`
}

export function stepTime(value: string | null, delta: number): string {
  const [hour = 0, minute = 0] = (value ?? '00:00').split(':').map(Number)
  const total = (((hour * 60 + minute + delta) % dayMinutes) + dayMinutes) % dayMinutes
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}

export type TimeInputProps = FieldProps & {
  value: string | null
  onChange: (value: string | null) => void
  step?: number
  name?: string
  required?: boolean
  disabled?: boolean
  size?: InputSize
  className?: string
}

export function TimeInput({
  value,
  onChange,
  step = 5,
  name,
  required,
  disabled,
  size = 'md',
  className,
  ...field
}: TimeInputProps) {
  const ids = useFieldIds(field)
  const [text, setText] = useState(value ?? '')
  useEffect(() => {
    setText((current) => (parseTime(current) === value ? current : (value ?? '')))
  }, [value])
  const commit = (next: string) => {
    setText(next)
    onChange(parseTime(next))
  }
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
    event.preventDefault()
    commit(stepTime(parseTime(text), event.key === 'ArrowUp' ? step : -step))
  }
  return (
    <div className={['e-field', 'e-time-field', className].filter(Boolean).join(' ')}>
      <FieldLabel ids={ids} label={field.label} hideLabel={field.hideLabel} />
      <input
        id={ids.controlId}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder="00:00"
        maxLength={5}
        name={name}
        required={required}
        disabled={disabled}
        value={text}
        aria-label={field['aria-label']}
        aria-labelledby={field.label ? undefined : ids.labelledBy}
        aria-describedby={ids.describedBy}
        aria-invalid={field.error ? true : undefined}
        className={inputClass(size, 'e-num e-time-input')}
        onChange={(event) => commit(maskTime(event.target.value))}
        onBlur={() => {
          const parsed = parseTime(text)
          if (parsed) setText(parsed)
        }}
        onKeyDown={onKeyDown}
      />
      <FieldNotes ids={ids} hint={field.hint} error={field.error} />
    </div>
  )
}
