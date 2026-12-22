import { Check, Copy } from '@phosphor-icons/react'
import { type ComponentProps, useEffect, useRef, useState } from 'react'
import { Button } from './button.js'

const copiedMs = 2000

export function CopyButton({
  value,
  label,
  copiedLabel,
  failedLabel,
  ...props
}: Omit<ComponentProps<typeof Button>, 'onClick' | 'children' | 'value'> & {
  value: string
  label: string
  copiedLabel: string
  failedLabel: string
}) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const copy = () => {
    Promise.resolve()
      .then(() => navigator.clipboard.writeText(value))
      .then(
        () => {
          setState('copied')
          clearTimeout(timer.current)
          timer.current = setTimeout(() => setState('idle'), copiedMs)
        },
        () => setState('failed'),
      )
  }
  return (
    <>
      <Button {...props} onClick={copy}>
        {state === 'copied' ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
        {state === 'copied' ? copiedLabel : label}
      </Button>
      {state === 'failed' ? (
        <span className="e-copy-failed" role="alert">
          {failedLabel}
        </span>
      ) : null}
    </>
  )
}
