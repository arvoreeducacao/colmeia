import { Check, Minus } from '@phosphor-icons/react'
import { type ButtonHTMLAttributes, type KeyboardEvent, type ReactNode, useRef } from 'react'
import { FormValue, useControllable, useFormReset } from './field.js'

export type ToggleLook = 'default' | 'pill' | 'plain'

type Native = Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  'type' | 'role' | 'value' | 'onChange' | 'defaultChecked' | 'children' | 'name'
>

export type CheckboxProps = Native & {
  checked?: boolean
  defaultChecked?: boolean
  indeterminate?: boolean
  onChange?: (checked: boolean) => void
  name?: string
  value?: string
  required?: boolean
  look?: ToggleLook
  children?: ReactNode
}

export function submitOnEnter(event: KeyboardEvent<HTMLButtonElement>) {
  if (event.key !== 'Enter') return
  event.preventDefault()
  event.currentTarget.form?.requestSubmit()
}

export function lookClass(base: string, look: ToggleLook, on: boolean, extra?: string): string {
  return [
    'e-toggle',
    look === 'pill' ? 'e-pill' : look === 'plain' ? '' : base,
    on ? 'is-on' : '',
    extra ?? '',
  ]
    .filter(Boolean)
    .join(' ')
}

export function Checkbox({
  checked: checkedProp,
  defaultChecked = false,
  indeterminate = false,
  onChange,
  name,
  value = 'on',
  required,
  look = 'default',
  className,
  disabled,
  children,
  onKeyDown,
  ...rest
}: CheckboxProps) {
  const [checked, setChecked, reset] = useControllable(checkedProp, defaultChecked, onChange)
  const button = useRef<HTMLButtonElement>(null)
  useFormReset(button, reset)
  const state = indeterminate ? 'mixed' : checked
  return (
    <>
      {/* biome-ignore lint/a11y/useSemanticElements: web/AGENTS.md forbids the native checkbox; this button follows the WAI-ARIA checkbox pattern */}
      <button
        {...rest}
        ref={button}
        type="button"
        role="checkbox"
        aria-checked={state}
        aria-required={required ? true : undefined}
        disabled={disabled}
        className={lookClass('e-check', look, checked || indeterminate, className)}
        onClick={() => setChecked(indeterminate ? true : !checked)}
        onKeyDown={(event) => {
          submitOnEnter(event)
          onKeyDown?.(event)
        }}
      >
        {look === 'default' ? (
          <span className="e-check-box" aria-hidden="true">
            {indeterminate ? <Minus weight="bold" /> : checked ? <Check weight="bold" /> : null}
          </span>
        ) : null}
        {children}
      </button>
      <FormValue
        name={name}
        value={checked && !indeterminate ? value : null}
        required={required}
        disabled={disabled}
        onFocus={() => button.current?.focus()}
      />
    </>
  )
}
