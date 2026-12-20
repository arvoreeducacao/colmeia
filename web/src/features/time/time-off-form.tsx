import { type FormEvent, useState } from 'react'
import { interpolate } from '../../i18n/format.js'
import { Button } from '../../ui/button.js'
import { Checkbox } from '../../ui/checkbox.js'
import { DateRangePicker } from '../../ui/date-picker.js'
import { Dialog } from '../../ui/dialog.js'
import { HelpTip } from '../../ui/help-tip.js'
import { RadioGroup } from '../../ui/radio-group.js'
import { askTimeOff, type TimeOffKind, TimeOffRequestError } from './api.js'
import { messages } from './messages.js'
import { failureMessage } from './pending.js'

const t = messages.form

const shiftDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)

export function TimeOffForm({
  today,
  noticeDays = 0,
  estimatedBalance = false,
  onSent,
}: {
  today: string
  noticeDays?: number
  estimatedBalance?: boolean
  onSent: () => void
}) {
  const [kind, setKind] = useState<TimeOffKind>('vacation')
  const [sell, setSell] = useState<'yes' | 'no' | null>(null)
  const [advance, setAdvance] = useState(false)
  const [sellError, setSellError] = useState(false)
  const vacation = kind === 'vacation'
  const earliest = vacation ? shiftDays(today, noticeDays) : today
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (vacation && sell === null) {
      setSellError(true)
      return
    }
    setSending(true)
    setError(null)
    try {
      await askTimeOff({
        kind,
        startDate,
        endDate: kind === 'day_off' && !endDate ? startDate : endDate,
        ...(vacation ? { sellDays: sell === 'yes', thirteenthAdvance: advance } : {}),
      })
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
    <form className="tf-form" onSubmit={(event) => void submit(event)}>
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
        requireEnd={vacation}
        min={earliest}
        today={today}
        value={{ start: startDate || null, end: endDate || null }}
        onChange={(range) => {
          setStartDate(range.start ?? '')
          setEndDate(range.end ?? '')
        }}
      />
      {vacation && noticeDays > 0 ? (
        <p className="tf-hint">{interpolate(t.noticeHint, { days: String(noticeDays) })}</p>
      ) : null}
      {vacation && estimatedBalance ? (
        <p className="tf-hint tf-hint-help">
          {t.estimatedHint}
          <HelpTip label={messages.timeOff.estimatedHelpLabel} text={messages.timeOff.estimatedHelp} />
        </p>
      ) : null}
      {vacation ? (
        <>
          <RadioGroup
            label={t.sellDays}
            className="tf-kind"
            name="sellDays"
            required
            options={[
              { value: 'no', label: t.sellNo },
              { value: 'yes', label: t.sellYes },
            ]}
            value={sell}
            error={sellError ? t.sellMissing : undefined}
            onChange={(value) => {
              setSell(value)
              setSellError(false)
            }}
          />
          <Checkbox checked={advance} onChange={setAdvance} name="thirteenthAdvance">
            {t.thirteenthAdvance}
          </Checkbox>
        </>
      ) : null}
      {error ? (
        <p className="tf-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="tf-form-actions">
        <Button type="submit" variant="primary" disabled={sending}>
          {sending ? t.sending : t.submit}
        </Button>
      </div>
    </form>
  )
}

export function TimeOffDialog({
  open,
  today,
  noticeDays,
  estimatedBalance,
  onClose,
  onSent,
}: {
  open: boolean
  today: string
  noticeDays?: number
  estimatedBalance?: boolean
  onClose: () => void
  onSent: () => void
}) {
  return (
    <Dialog open={open} onClose={onClose} title={t.title} description={t.description} className="tf-ask">
      <TimeOffForm
        today={today}
        noticeDays={noticeDays}
        estimatedBalance={estimatedBalance}
        onSent={onSent}
      />
    </Dialog>
  )
}
