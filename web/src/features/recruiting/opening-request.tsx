import { ArrowRight } from '@phosphor-icons/react'
import { type FormEvent, useEffect, useId, useRef, useState } from 'react'
import { ApiError } from '../../api/fetch-json.js'
import { interpolate, plural } from '../../i18n/format.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { openingRequestMaxLength, openingRequestMinLength, type RequestedOpening } from './api/schemas.js'
import { messages } from './messages.js'
import { useRecruiting } from './recruiting-context.js'

const text = messages.openingRequest

export type RequestFailure = keyof typeof text.failed

type RequestState =
  | { kind: 'idle' }
  | { kind: 'sending' }
  | { kind: 'failed'; reason: RequestFailure }
  | { kind: 'sent'; opening: RequestedOpening }

export function failureOf(error: unknown): RequestFailure {
  if (error instanceof ApiError && error.status === 403) return 'forbidden'
  if (error instanceof ApiError && error.status === 503) return 'agent'
  return 'other'
}

export function asksQuestions(opening: RequestedOpening): boolean {
  return opening.status === 'intake' && opening.questions.length > 0
}

export function sentLine(opening: RequestedOpening): string {
  const line = asksQuestions(opening)
    ? plural(opening.questions.length, text.sent.questions)
    : text.sent.draft
  return interpolate(line, { title: opening.title })
}

export function RequestSent({ opening, onClose }: { opening: RequestedOpening; onClose: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    heading.current?.focus()
  }, [])
  return (
    <div className="rc-request-body">
      <h2 ref={heading} className="rc-request-title" tabIndex={-1}>
        {text.sent.title}
      </h2>
      <p className="rc-request-line">{sentLine(opening)}</p>
      <div className="rc-request-actions">
        <ButtonLink to={`/openings/${opening.id}`} variant="primary" size="sm">
          {asksQuestions(opening) ? text.sent.answer : text.sent.seeDraft}
          <ArrowRight aria-hidden="true" />
        </ButtonLink>
        <Button size="sm" variant="quiet" onClick={onClose}>
          {text.close}
        </Button>
      </div>
    </div>
  )
}

export function OpeningRequestBox({
  id,
  onClose,
  onSent,
}: {
  id: string
  onClose: () => void
  onSent: () => void
}) {
  const { client } = useRecruiting()
  const titleId = useId()
  const inputId = useId()
  const hintId = useId()
  const input = useRef<HTMLTextAreaElement>(null)
  const [value, setValue] = useState('')
  const [state, setState] = useState<RequestState>({ kind: 'idle' })
  const ready = value.trim().length >= openingRequestMinLength
  const sending = state.kind === 'sending'

  useEffect(() => {
    input.current?.focus()
  }, [])

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!ready || sending) return
    setState({ kind: 'sending' })
    client.requestOpening(value.trim()).then(
      (opening) => {
        setState({ kind: 'sent', opening })
        onSent()
      },
      (error: unknown) => setState({ kind: 'failed', reason: failureOf(error) }),
    )
  }

  if (state.kind === 'sent') {
    return (
      <section id={id} className="rc-request" aria-label={text.sent.title}>
        <RequestSent opening={state.opening} onClose={onClose} />
      </section>
    )
  }

  return (
    <section id={id} className="rc-request" aria-labelledby={titleId}>
      <form className="rc-request-body" onSubmit={submit}>
        <h2 id={titleId} className="rc-request-title">
          {text.title}
        </h2>
        <label htmlFor={inputId} className="rc-request-label">
          {text.label}
        </label>
        <textarea
          ref={input}
          id={inputId}
          className="rc-textarea"
          rows={4}
          maxLength={openingRequestMaxLength}
          placeholder={text.placeholder}
          aria-describedby={hintId}
          value={value}
          onChange={(event) => {
            setValue(event.target.value)
            if (!sending) setState({ kind: 'idle' })
          }}
        />
        <p id={hintId} className="rc-box-note">
          {text.hint}
        </p>
        <div className="rc-request-actions">
          <Button type="submit" variant="primary" size="sm" disabled={!ready || sending}>
            {text.send}
          </Button>
          <Button size="sm" variant="quiet" disabled={sending} onClick={onClose}>
            {text.cancel}
          </Button>
          <p
            className={
              state.kind === 'failed' ? 'rc-error rc-request-status' : 'rc-box-note rc-request-status'
            }
            role="status"
          >
            {state.kind === 'failed' ? text.failed[state.reason] : sending ? text.sending : ''}
          </p>
        </div>
      </form>
    </section>
  )
}
