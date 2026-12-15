import { Sparkle } from '@phosphor-icons/react'
import { type FormEvent, useId, useState } from 'react'
import { Button } from '../../ui/button.js'
import { messages } from './messages.js'

export function AskAgent({
  label,
  placeholder,
  sent,
  onAsk,
}: {
  label: string
  placeholder: string
  sent: string
  onAsk: (text: string) => Promise<void>
}) {
  const inputId = useId()
  const [value, setValue] = useState('')
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle')
  const submit = (event: FormEvent) => {
    event.preventDefault()
    const request = value.trim()
    if (!request) return
    setState('sending')
    onAsk(request).then(
      () => {
        setValue('')
        setState('sent')
      },
      () => setState('failed'),
    )
  }
  return (
    <form className="rc-ask" onSubmit={submit}>
      <label htmlFor={inputId} className="e-visually-hidden">
        {label}
      </label>
      <Sparkle className="rc-ask-icon" aria-hidden="true" />
      <input
        className="rc-ask-input"
        id={inputId}
        value={value}
        placeholder={placeholder}
        maxLength={2000}
        onChange={(event) => {
          setValue(event.target.value)
          if (state !== 'sending') setState('idle')
        }}
      />
      <Button type="submit" size="sm" variant="quiet" disabled={state === 'sending' || !value.trim()}>
        {messages.askSend}
      </Button>
      <p className="rc-ask-status" role="status">
        {state === 'sent' ? sent : state === 'failed' ? messages.actionFailed : ''}
      </p>
    </form>
  )
}
