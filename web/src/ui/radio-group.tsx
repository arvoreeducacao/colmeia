import { type KeyboardEvent, type ReactNode, useRef } from 'react'
import { lookClass, submitOnEnter, type ToggleLook } from './checkbox.js'
import { FieldNotes, FormValue, joinIds, useControllable, useFieldIds, useFormReset } from './field.js'
import { firstEnabled, stepIndex } from './listbox.js'

export type RadioOption<V extends string> = {
  value: V
  label: ReactNode
  disabled?: boolean
  className?: string
  'aria-label'?: string
}

export type RadioGroupProps<V extends string> = {
  label: ReactNode
  hideLabel?: boolean
  options: readonly RadioOption<V>[]
  value?: V | null
  defaultValue?: V | null
  onChange?: (value: V) => void
  name?: string
  required?: boolean
  disabled?: boolean
  hint?: ReactNode
  error?: ReactNode
  look?: ToggleLook
  className?: string
  'aria-describedby'?: string
}

const moves: Record<string, 1 | -1> = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }

export function tabStop(
  options: readonly { disabled?: boolean }[],
  checked: number,
  groupDisabled = false,
): number {
  if (groupDisabled) return -1
  return checked >= 0 && !options[checked]?.disabled ? checked : firstEnabled(options)
}

export function RadioGroup<V extends string>(props: RadioGroupProps<V>) {
  const { options, disabled, look = 'default', className } = props
  const ids = useFieldIds({ label: props.label, hint: props.hint, error: props.error })
  const { onChange } = props
  const [value, setValue, reset] = useControllable<V | null>(
    props.value,
    props.defaultValue ?? null,
    (next) => {
      if (next !== null) onChange?.(next)
    },
  )
  const buttons = useRef<(HTMLButtonElement | null)[]>([])
  const checked = options.findIndex((option) => option.value === value)
  const stop = tabStop(
    options.map((option) => ({ disabled: disabled || option.disabled })),
    checked,
  )
  const first = useRef<HTMLButtonElement | null>(null)
  useFormReset(first, reset)

  const choose = (index: number) => {
    const option = options[index]
    if (!option || option.disabled || disabled) return
    if (option.value !== value) setValue(option.value)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const step = moves[event.key]
    if (step) {
      event.preventDefault()
      const next = stepIndex(
        options.map((option) => ({ label: '', disabled: disabled || option.disabled })),
        index,
        step,
        true,
      )
      buttons.current[next]?.focus()
      choose(next)
      return
    }
    if (event.key === ' ') {
      event.preventDefault()
      choose(index)
      return
    }
    submitOnEnter(event)
  }

  return (
    <div
      role="radiogroup"
      aria-labelledby={ids.labelId}
      aria-describedby={joinIds(props['aria-describedby'], ids.describedBy)}
      aria-required={props.required ? true : undefined}
      aria-invalid={props.error ? true : undefined}
      aria-disabled={disabled ? true : undefined}
      className={className ? `e-radios ${className}` : 'e-radios'}
    >
      <span id={ids.labelId} className={props.hideLabel ? 'e-visually-hidden' : 'e-radios-label'}>
        {props.label}
      </span>
      {options.map((option, index) => {
        const on = index === checked
        return (
          // biome-ignore lint/a11y/useSemanticElements: web/AGENTS.md forbids the native radio; this button follows the WAI-ARIA radio group pattern
          <button
            key={option.value}
            ref={(element) => {
              buttons.current[index] = element
              if (index === 0) first.current = element
            }}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={option['aria-label']}
            data-value={option.value}
            tabIndex={index === stop ? 0 : -1}
            disabled={disabled || option.disabled}
            className={lookClass('e-radio', look, on, option.className)}
            onClick={() => choose(index)}
            onKeyDown={(event) => onKeyDown(event, index)}
            onKeyUp={(event) => {
              if (event.key === ' ') event.preventDefault()
            }}
          >
            {look === 'default' ? <span className="e-radio-mark" aria-hidden="true" /> : null}
            {option.label}
          </button>
        )
      })}
      <FormValue
        name={props.name}
        value={value}
        required={props.required}
        disabled={disabled}
        onFocus={() => buttons.current[stop]?.focus()}
      />
      <FieldNotes ids={ids} hint={props.hint} error={props.error} />
    </div>
  )
}
