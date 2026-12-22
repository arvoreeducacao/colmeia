import { FieldLabel, FieldNotes, useFieldIds } from '../../ui/field.js'
import { Input } from '../../ui/input.js'

export function TextField({
  label,
  hint,
  error,
  value,
  maxLength,
  type,
  inputMode,
  onChange,
}: {
  label: string
  hint?: string
  error?: string
  value: string
  maxLength: number
  type?: 'url'
  inputMode?: 'numeric'
  onChange: (value: string) => void
}) {
  const ids = useFieldIds({ label, hint, error })
  return (
    <div className="lr-field">
      <FieldLabel ids={ids} label={label} />
      <Input
        id={ids.controlId}
        type={type}
        inputMode={inputMode}
        value={value}
        maxLength={maxLength}
        autoComplete="off"
        aria-invalid={error ? true : undefined}
        aria-describedby={ids.describedBy}
        onChange={(event) => onChange(event.target.value)}
      />
      <FieldNotes ids={ids} hint={hint} error={error} />
    </div>
  )
}
