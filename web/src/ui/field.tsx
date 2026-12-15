import { WarningCircle } from '@phosphor-icons/react'
import {
  type ChangeEvent,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react'

export type FieldProps = {
  id?: string
  label?: ReactNode
  hideLabel?: boolean
  hint?: ReactNode
  error?: ReactNode
  'aria-label'?: string
  'aria-labelledby'?: string
  'aria-describedby'?: string
}

export type FieldIds = {
  controlId: string
  labelId: string
  hintId: string
  errorId: string
  labelledBy: string | undefined
  describedBy: string | undefined
}

export function joinIds(...ids: (string | false | null | undefined)[]): string | undefined {
  const joined = ids.filter(Boolean).join(' ')
  return joined || undefined
}

export function useFieldIds(props: FieldProps, extraDescription?: string): FieldIds {
  const base = useId()
  const controlId = props.id ?? `${base}control`
  const labelId = `${base}label`
  const hintId = `${base}hint`
  const errorId = `${base}error`
  return {
    controlId,
    labelId,
    hintId,
    errorId,
    labelledBy: props['aria-labelledby'] ?? (props.label ? labelId : undefined),
    describedBy: joinIds(
      props['aria-describedby'],
      extraDescription,
      props.hint ? hintId : null,
      props.error ? errorId : null,
    ),
  }
}

export function FieldLabel({
  ids,
  label,
  hideLabel,
  htmlFor,
}: {
  ids: FieldIds
  label: ReactNode
  hideLabel?: boolean
  htmlFor?: string
}) {
  if (!label) return null
  return (
    <label
      id={ids.labelId}
      htmlFor={htmlFor ?? ids.controlId}
      className={hideLabel ? 'e-visually-hidden' : 'e-label'}
    >
      {label}
    </label>
  )
}

export function FieldNotes({ ids, hint, error }: { ids: FieldIds; hint?: ReactNode; error?: ReactNode }) {
  return (
    <>
      {hint ? (
        <span id={ids.hintId} className="e-field-hint">
          {hint}
        </span>
      ) : null}
      {error ? (
        <span id={ids.errorId} className="e-field-error">
          <WarningCircle weight="fill" aria-hidden="true" />
          {error}
        </span>
      ) : null}
    </>
  )
}

export function useControllable<T>(
  value: T | undefined,
  defaultValue: T,
  onChange: ((value: T) => void) | undefined,
): [T, (next: T) => void, () => void] {
  const [own, setOwn] = useState(defaultValue)
  const controlled = value !== undefined
  const initial = useRef(defaultValue)
  const latest = useRef(onChange)
  latest.current = onChange
  const set = useCallback(
    (next: T) => {
      if (!controlled) setOwn(next)
      latest.current?.(next)
    },
    [controlled],
  )
  const reset = useCallback(() => {
    if (!controlled) setOwn(initial.current)
  }, [controlled])
  return [controlled ? value : own, set, reset]
}

export function useFormReset(
  element: RefObject<{ form: HTMLFormElement | null } | null>,
  onReset: () => void,
) {
  const latest = useRef(onReset)
  latest.current = onReset
  useEffect(() => {
    const form = element.current?.form
    if (!form) return
    const listener = () => latest.current()
    form.addEventListener('reset', listener)
    return () => form.removeEventListener('reset', listener)
  }, [element])
}

const keep = (_event: ChangeEvent<HTMLInputElement>) => undefined

export function FormValue({
  name,
  value,
  required,
  disabled,
  onFocus,
}: {
  name?: string
  value: string | null
  required?: boolean
  disabled?: boolean
  onFocus: () => void
}) {
  if (!name && !required) return null
  return (
    <input
      type="text"
      className="e-form-value"
      tabIndex={-1}
      aria-hidden="true"
      autoComplete="off"
      name={value === null ? undefined : name}
      value={value ?? ''}
      required={required}
      disabled={disabled}
      onChange={keep}
      onFocus={onFocus}
    />
  )
}
