import { type FormEvent, useId, useState } from 'react'
import { Button } from '../../ui/button.js'
import { DateRangePicker } from '../../ui/date-picker.js'
import { RadioGroup } from '../../ui/radio-group.js'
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
      <RadioGroup
        label={t.kind}
        className="tf-kind"
        name="kind"
        options={[
          { value: 'vacation', label: t.vacation },
          { value: 'day_off', label: t.dayOff },
        ]}
        value={kind}
        onChange={setKind}
      />
      <DateRangePicker
        label={t.period}
        hideLabel
        startLabel={t.start}
        endLabel={t.end}
        startName="startDate"
        endName="endDate"
        required
        requireEnd={kind === 'vacation'}
        min={today}
        today={today}
        value={{ start: startDate || null, end: endDate || null }}
        onChange={(range) => {
          setStartDate(range.start ?? '')
          setEndDate(range.end ?? '')
        }}
      />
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
