import { ArrowRight, Sparkle } from '@phosphor-icons/react'
import { type FormEvent, useEffect, useId, useRef, useState } from 'react'
import { ApiError } from '../../api/fetch-json.js'
import { interpolate, plural } from '../../i18n/format.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { Dialog } from '../../ui/dialog.js'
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

export function DraftPanel({ request, opening }: { request: string; opening?: RequestedOpening }) {
  const questions = opening && asksQuestions(opening) ? opening.questions : []
  return (
    <section className="rc-draft" aria-label={text.draft.label} aria-busy={opening ? undefined : true}>
      <p className="rc-draft-head">
        <Sparkle aria-hidden="true" weight="fill" />
        {opening ? text.draft.ready : text.draft.reading}
      </p>
      {opening ? <blockquote className="rc-draft-quote">{request}</blockquote> : null}
      <dl className="rc-draft-fields">
        <div className="rc-draft-field">
          <dt>{text.draft.role}</dt>
          <dd>{opening ? opening.title : <span className="sk-bone rc-draft-bone" />}</dd>
        </div>
        <div className="rc-draft-field">
          <dt>{text.draft.questions}</dt>
          <dd>
            {!opening ? (
              <span className="rc-draft-bones">
                <span className="sk-bone" />
                <span className="sk-bone rc-draft-bone-short" />
              </span>
            ) : questions.length > 0 ? (
              <ul className="rc-draft-list">
                {questions.map((question) => (
                  <li key={question.id}>{question.question}</li>
                ))}
              </ul>
            ) : (
              text.draft.noQuestions
            )}
          </dd>
        </div>
      </dl>
    </section>
  )
}

export function RequestSent({
  opening,
  request,
  onClose,
}: {
  opening: RequestedOpening
  request: string
  onClose: () => void
}) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    heading.current?.focus()
  }, [])
  return (
    <div className="rc-request-body">
      <h3 ref={heading} className="rc-request-title" tabIndex={-1}>
        {text.sent.title}
      </h3>
      <p className="rc-request-line">{sentLine(opening)}</p>
      <DraftPanel request={request} opening={opening} />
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

export function Suggestions({ onPick }: { onPick: (suggestion: string) => void }) {
  return (
    <div className="rc-suggestions">
      <p className="rc-suggestions-label">{text.suggestions.label}</p>
      <ul className="rc-suggestions-list">
        {text.suggestions.items.map((item) => (
          <li key={item}>
            <button type="button" className="rc-suggestion" onClick={() => onPick(item)}>
              {item}
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

export function OpeningRequestForm({ onClose, onSent }: { onClose: () => void; onSent: () => void }) {
  const { client } = useRecruiting()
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

  if (state.kind === 'sent')
    return <RequestSent opening={state.opening} request={value.trim()} onClose={onClose} />

  return (
    <form className="rc-request-body" onSubmit={submit}>
      <label htmlFor={inputId} className="rc-request-label">
        {text.label}
      </label>
      <textarea
        ref={input}
        id={inputId}
        className="rc-textarea"
        rows={3}
        maxLength={openingRequestMaxLength}
        aria-describedby={hintId}
        readOnly={sending}
        value={value}
        onChange={(event) => {
          setValue(event.target.value)
          if (!sending) setState({ kind: 'idle' })
        }}
      />
      <p id={hintId} className="rc-box-note">
        {text.hint}
      </p>
      {sending ? (
        <DraftPanel request={value.trim()} />
      ) : value.trim().length === 0 ? (
        <Suggestions
          onPick={(suggestion) => {
            setValue(suggestion)
            setState({ kind: 'idle' })
            input.current?.focus()
          }}
        />
      ) : null}
      <div className="rc-request-actions">
        <Button type="submit" variant="primary" size="sm" disabled={!ready || sending}>
          {text.send}
        </Button>
        <Button size="sm" variant="quiet" disabled={sending} onClick={onClose}>
          {text.cancel}
        </Button>
        <p
          className={
            state.kind === 'failed'
              ? 'rc-error rc-request-status'
              : sending
                ? 'e-visually-hidden'
                : 'rc-box-note rc-request-status'
          }
          role="status"
        >
          {state.kind === 'failed' ? text.failed[state.reason] : sending ? text.sending : ''}
        </p>
      </div>
    </form>
  )
}

export function OpeningRequestDialog({
  open,
  onClose,
  onSent,
}: {
  open: boolean
  onClose: () => void
  onSent: () => void
}) {
  return (
    <Dialog open={open} title={text.title} onClose={onClose} className="rc-request-dialog">
      <OpeningRequestForm onClose={onClose} onSent={onSent} />
    </Dialog>
  )
}
