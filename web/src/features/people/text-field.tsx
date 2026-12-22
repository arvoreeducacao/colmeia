import type { InputHTMLAttributes } from 'react'
import { FieldLabel, FieldNotes, useFieldIds } from '../../ui/field.js'
import { Input } from '../../ui/input.js'

export function TextField({
  label,
  hint,
  error,
  value,
  onChange,
  ...input
}: {
  label: string
  hint?: string
  error?: string
  value: string
  onChange: (value: string) => void
} & Pick<InputHTMLAttributes<HTMLInputElement>, 'inputMode' | 'maxLength'>) {
  const ids = useFieldIds({ label, hint, error })
  return (
    <div className="pp-field">
      <FieldLabel ids={ids} label={label} />
      <Input
        id={ids.controlId}
        value={value}
        autoComplete="off"
        aria-invalid={error ? true : undefined}
        aria-describedby={ids.describedBy}
        onChange={(event) => onChange(event.target.value)}
        {...input}
      />
      <FieldNotes ids={ids} hint={hint} error={error} />
    </div>
  )
}
