import { Link } from 'react-router'
import { interpolate } from '../../i18n/format.js'
import { StatusDot } from '../../ui/status-dot.js'
import type { StepView } from './api.js'
import {
  byEmailDate,
  emailDots,
  emailOutput,
  emailRoute,
  emailState,
  emailTitle,
  emailWhen,
} from './emails.js'
import { messages } from './messages.js'
import '../recruiting/my-openings.css'

const text = messages.emails

function EmailRow({ requestId, step }: { requestId: string; step: StepView }) {
  const state = emailState(step)
  const { draft } = emailOutput(step)
  const title = emailTitle(step.definition.name)
  const waits = step.status === 'awaiting_approval' && step.canDecide
  return (
    <li className="mo-row adm-email">
      <span className="adm-email-date">{emailWhen(step)}</span>
      <span className="mo-text">
        <span className="mo-title">
          {draft ? (
            <Link className="mo-title-link" to={emailRoute(requestId, step.key)}>
              {title}
            </Link>
          ) : (
            title
          )}
        </span>
        {step.definition.detail ? <span className="mo-muted">{step.definition.detail}</span> : null}
      </span>
      <span className={state === 'later' || state === 'skipped' ? 'mo-fact' : 'mo-fact is-strong'}>
        <StatusDot status={emailDots[state]} />
        {text.states[state]}
      </span>
      <span className="adm-email-open" aria-hidden="true">
        {draft ? (waits ? text.read : text.see) : null}
      </span>
    </li>
  )
}

export function EmailList({
  requestId,
  name,
  emails,
}: {
  requestId: string
  name: string
  emails: readonly StepView[]
}) {
  return (
    <section className="mo-group" aria-labelledby="adm-emails-title">
      <h2 className="mo-group-title adm-emails-title" id="adm-emails-title">
        {interpolate(text.title, { name })} <span className="mo-muted">{text.where}</span>
      </h2>
      <ul className="mo-list">
        {byEmailDate(emails).map((step) => (
          <EmailRow key={step.key} requestId={requestId} step={step} />
        ))}
      </ul>
    </section>
  )
}
