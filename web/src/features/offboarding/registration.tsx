import { WarningCircle } from '@phosphor-icons/react'
import { type FormEvent, useState } from 'react'
import { formatCalendarDate, interpolate } from '../../i18n/format.js'
import { Button } from '../../ui/button.js'
import { FieldLabel, FieldNotes, useFieldIds } from '../../ui/field.js'
import { Input } from '../../ui/input.js'
import { StatusDot } from '../../ui/status-dot.js'
import { localDate } from '../admission/view.js'
import {
  confirmContact,
  type OffboardingDetails,
  type RegisteredAsk,
  type RegisteredContact,
  WorkEmailError,
} from './api.js'
import { messages } from './messages.js'
import { firstName } from './view.js'

const t = messages.register
const dayOf = (at: string) => formatCalendarDate(localDate(new Date(at)))
const looksLikeEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)

function AskFacts({ ask, name }: { ask: RegisteredAsk; name: string }) {
  const facts = [
    {
      label: ask.own ? t.wantedDay : t.expectedDay,
      value: ask.lastDay ? formatCalendarDate(ask.lastDay) : null,
    },
    { label: t.reason, value: ask.reason },
    { label: ask.own ? t.comment.own : t.comment.other, value: ask.comment },
  ].filter((fact) => fact.value)
  return (
    <div className={ask.cancelledAt ? 'of-said is-cancelled' : 'of-said'}>
      <p className="of-said-who">
        {interpolate(ask.own ? t.askedByLeaver : t.askedByOther, {
          name,
          by: ask.byName,
          date: dayOf(ask.askedAt),
        })}
      </p>
      {ask.cancelledAt ? (
        <p className="of-hint">{interpolate(t.cancelled, { name, date: dayOf(ask.cancelledAt) })}</p>
      ) : null}
      {facts.length > 0 ? (
        <dl className="of-facts">
          {facts.map((fact) => (
            <div key={fact.label}>
              <dt>{fact.label}</dt>
              <dd className="of-said-value">{fact.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </div>
  )
}

export function ContactForm({
  email: current,
  save,
  onClose,
}: {
  email: string
  save: (email: string) => Promise<unknown>
  onClose: () => void
}) {
  const [email, setEmail] = useState(current)
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const ids = useFieldIds({ label: t.email, error: problem ?? undefined })
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    if (!looksLikeEmail(email.trim())) {
      setProblem(t.invalid)
      return
    }
    setBusy(true)
    try {
      await save(email.trim())
      onClose()
    } catch (error) {
      setProblem(error instanceof WorkEmailError ? t.workEmail : t.failed)
      setBusy(false)
    }
  }
  return (
    <form className="of-contact-form" noValidate onSubmit={(event) => void submit(event)}>
      <div className="e-field">
        <FieldLabel ids={ids} label={t.email} />
        <Input
          id={ids.controlId}
          type="email"
          autoComplete="off"
          maxLength={254}
          value={email}
          aria-invalid={problem ? true : undefined}
          aria-describedby={ids.describedBy}
          onChange={(event) => {
            setEmail(event.target.value)
            setProblem(null)
          }}
        />
        <FieldNotes ids={ids} error={problem ?? undefined} />
      </div>
      <div className="of-actions">
        <Button type="submit" size="sm" variant="primary" disabled={busy}>
          {busy ? t.saving : t.save}
        </Button>
        <Button size="sm" variant="quiet" disabled={busy} onClick={onClose}>
          {t.cancel}
        </Button>
      </div>
    </form>
  )
}

export function ContactLine({
  contact,
  canChange,
  save,
}: {
  contact: RegisteredContact | null
  canChange: boolean
  save: (email: string) => Promise<unknown>
}) {
  const [editing, setEditing] = useState(false)
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle')
  if (editing)
    return <ContactForm email={contact?.email ?? ''} save={save} onClose={() => setEditing(false)} />
  const waits = contact?.source === 'admission'
  const confirm = async () => {
    if (!contact) return
    setState('busy')
    try {
      await save(contact.email)
      setState('idle')
    } catch {
      setState('failed')
    }
  }
  return (
    <div className="of-contact">
      <div className="of-contact-line">
        <dl className="of-facts">
          <div>
            <dt>{t.email}</dt>
            <dd className="of-said-value">
              {contact && !waits ? null : <StatusDot status="warn" />}
              {contact?.email ?? t.noEmail}
            </dd>
          </div>
        </dl>
        {canChange ? (
          <div className="of-actions">
            {waits ? (
              <Button size="sm" disabled={state === 'busy'} onClick={() => void confirm()}>
                {state === 'busy' ? t.saving : t.confirm}
              </Button>
            ) : null}
            <Button size="sm" variant="tertiary" onClick={() => setEditing(true)}>
              {contact ? t.change : t.write}
            </Button>
          </div>
        ) : null}
      </div>
      {contact ? (
        <p className="of-hint">
          {contact.confirmedAt
            ? interpolate(t.confirmed, {
                name: contact.confirmedByName ?? '',
                date: dayOf(contact.confirmedAt),
              })
            : t.fromAdmission}
        </p>
      ) : null}
      {state === 'failed' ? (
        <p className="e-field-error" role="alert">
          <WarningCircle weight="fill" aria-hidden="true" />
          {t.failed}
        </p>
      ) : null}
    </div>
  )
}

export const contactIsConfirmed = (details: Pick<OffboardingDetails, 'contact'>) =>
  details.contact?.confirmedAt != null

export function ContactPanel({
  details,
  canChange,
  title = t.email,
  onChanged,
}: {
  details: OffboardingDetails
  canChange: boolean
  title?: string
  onChanged: () => void
}) {
  return (
    <section className="of-contact-panel" aria-label={title}>
      <ContactLine
        contact={details.contact}
        canChange={canChange}
        save={async (email) => {
          await confirmContact(details.requestId, email)
          onChanged()
        }}
      />
    </section>
  )
}

export function Registration({
  details,
  peopleTeam,
  open,
  onChanged,
}: {
  details: OffboardingDetails
  peopleTeam: boolean
  open: boolean
  onChanged: () => void
}) {
  const name = firstName(details.person.name)
  return (
    <section className="mo-group" aria-labelledby="of-register">
      <h2 id="of-register" className="mo-group-title jo-title">
        {t.title}
      </h2>
      <div className="of-register">
        {details.asks.map((ask) => (
          <AskFacts key={`${ask.byName}:${ask.askedAt}`} ask={ask} name={name} />
        ))}
        <ContactLine
          contact={details.contact}
          canChange={peopleTeam && open}
          save={async (email) => {
            await confirmContact(details.requestId, email)
            onChanged()
          }}
        />
      </div>
    </section>
  )
}
