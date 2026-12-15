import { type FormEvent, useId, useState } from 'react'
import { Button } from '../../ui/button.js'
import { askTimeOff, type TimeOffKind, TimeOffRequestError } from './api.js'
import { messages } from './messages.js'
import { failureMessage } from './pending.js'

const t = messages.form

export function TimeOffForm({
  today,
  onSent,
  onClose,
}: {
  today: string
  onSent: () => void
  onClose: () => void
}) {
  const id = useId()
  const [kind, setKind] = useState<TimeOffKind>('vacation')
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setSending(true)
    setError(null)
    try {
      await askTimeOff({ kind, startDate, endDate: kind === 'day_off' && !endDate ? startDate : endDate })
      onSent()
    } catch (failure) {
      setError(
        failure instanceof TimeOffRequestError
          ? failureMessage(failure.failure)
          : messages.form.errors.unknown,
      )
    } finally {
      setSending(false)
    }
  }

  return (
    <form className="e-card tf-form" aria-labelledby={`${id}-title`} onSubmit={(event) => void submit(event)}>
      <h2 className="e-h2" id={`${id}-title`}>
        {t.title}
      </h2>
      <fieldset className="tf-kind">
        <legend>{t.kind}</legend>
        <label>
          <input
            type="radio"
            name={`${id}-kind`}
            checked={kind === 'vacation'}
            onChange={() => setKind('vacation')}
          />
          {t.vacation}
        </label>
        <label>
          <input
            type="radio"
            name={`${id}-kind`}
            checked={kind === 'day_off'}
            onChange={() => setKind('day_off')}
          />
          {t.dayOff}
        </label>
      </fieldset>
      <div className="tf-dates">
        <label htmlFor={`${id}-start`}>
          {t.start}
          <input
            id={`${id}-start`}
            type="date"
            required
            min={today}
            value={startDate}
            onChange={(event) => setStartDate(event.target.value)}
          />
        </label>
        <label htmlFor={`${id}-end`}>
          {t.end}
          <input
            id={`${id}-end`}
            type="date"
            required={kind === 'vacation'}
            min={startDate || today}
            value={endDate}
            onChange={(event) => setEndDate(event.target.value)}
          />
        </label>
      </div>
      {error ? (
        <p className="tf-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="tf-actions">
        <Button type="submit" variant="primary" disabled={sending}>
          {sending ? t.sending : t.submit}
        </Button>
        <Button variant="quiet" onClick={onClose}>
          {t.close}
        </Button>
      </div>
    </form>
  )
}
