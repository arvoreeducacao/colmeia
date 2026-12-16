import type { InputHTMLAttributes, Ref, TextareaHTMLAttributes } from 'react'

export type InputSize = 'sm' | 'md' | 'lg'

function classes(...names: (string | false | undefined)[]): string {
  return names.filter(Boolean).join(' ')
}

export function inputClass(size: InputSize = 'md', extra?: string): string {
  return classes('e-control', `e-control-${size}`, 'e-input', extra)
}

export function Input({
  size = 'md',
  className,
  type = 'text',
  ref,
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> & { size?: InputSize; ref?: Ref<HTMLInputElement> }) {
  return <input ref={ref} type={type} className={inputClass(size, className)} {...props} />
}

export function Textarea({
  className,
  ref,
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement> & { ref?: Ref<HTMLTextAreaElement> }) {
  return (
    <textarea ref={ref} className={classes('e-control', 'e-input', 'e-textarea', className)} {...props} />
  )
}
