import { type FormEvent, useEffect, useId, useState } from 'react'
import { AiMark } from '../../ui/ai.js'
import { Button } from '../../ui/button.js'
import { messages } from './messages.js'

export function AskAgent({
  label,
  placeholder,
  sent,
  sentForMs,
  inputId: givenId,
  onAsk,
}: {
  label: string
  placeholder: string
  sent: string
  sentForMs?: number
  inputId?: string
  onAsk: (text: string) => Promise<void>
}) {
  const generatedId = useId()
  const inputId = givenId ?? generatedId
  const [value, setValue] = useState('')
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle')
  useEffect(() => {
    if (state !== 'sent' || sentForMs === undefined) return
    const id = setTimeout(() => setState('idle'), sentForMs)
    return () => clearTimeout(id)
  }, [state, sentForMs])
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
      <AiMark className="rc-ask-icon" />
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
