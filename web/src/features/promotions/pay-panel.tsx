import { ArrowRight, LockSimple } from '@phosphor-icons/react'
import { type FormEvent, useId, useState } from 'react'
import { formatCalendarDate, interpolate, plural } from '../../i18n/format.js'
import { Button } from '../../ui/button.js'
import { Input } from '../../ui/input.js'
import type { StepView } from '../admission/api.js'
import { parseMoney } from '../people/format.js'
import { useReloadable } from '../time/use-reloadable.js'
import { loadPay, type PayView, saveSalary } from './api.js'
import { messages } from './messages.js'
import { bandPlace } from './view.js'

const t = messages.pay

export function PayLock() {
  return (
    <span className="pr-lock">
      <LockSimple aria-hidden="true" />
      {t.only}
    </span>
  )
}

function Band({ band, value }: { band: PayView['band']; value: string | null }) {
  if (!band) return <p className="pr-muted">{t.band.zero}</p>
  if (band.people === 1) return <p className="pr-muted">{interpolate(t.band.one, { low: band.low })}</p>
  const spot = value
    ? bandPlace(Number(value), Number(parseMoney(band.low)), Number(parseMoney(band.high)))
    : null
  return (
    <div className="pr-band">
      <div className="pr-band-line" aria-hidden="true">
        {spot ? <span className="pr-band-dot" style={{ left: `${spot.left}%` }} /> : null}
      </div>
      <div className="pr-band-ends">
        <span>{band.low}</span>
        <span>{plural(band.people, t.band)}</span>
        <span>{band.high}</span>
      </div>
      <p className="pr-muted pr-band-place" aria-live="polite">
        {spot && spot.place !== 'in' ? t.place[spot.place] : null}
      </p>
    </div>
  )
}

export function PayFields({
  pay,
  step,
  effectiveDate,
  save,
}: {
  pay: PayView
  step: Pick<StepView, 'status' | 'canDecide'> | undefined
  effectiveDate: string | null
  save: (salary: string) => Promise<unknown>
}) {
  const [typed, setTyped] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const fieldId = useId()
  const records = step?.status === 'awaiting_approval' && step.canDecide
  const recorded = step?.status === 'done'
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    if (!parseMoney(typed)) {
      setProblem(t.invalid)
      return
    }
    setBusy(true)
    setProblem(null)
    try {
      await save(typed.trim())
    } catch {
      setProblem(t.saveFailed)
    } finally {
      setBusy(false)
    }
  }
  return (
    <form className="pr-pay" noValidate onSubmit={(event) => void submit(event)}>
      <div className="pr-pay-values">
        <p className={records ? 'pr-pay-now is-old' : 'pr-pay-now'}>
          <span className="e-visually-hidden">{t.before}: </span>
          {pay.current ?? t.missing}
        </p>
        {records ? (
          <>
            <ArrowRight aria-hidden="true" />
            <label className="e-visually-hidden" htmlFor={fieldId}>
              {t.after}
            </label>
            <span className="pr-pay-new">
              <span aria-hidden="true">R$</span>
              <Input
                id={fieldId}
                size="lg"
                inputMode="decimal"
                autoComplete="off"
                maxLength={14}
                placeholder={t.placeholder}
                value={typed}
                aria-invalid={problem ? true : undefined}
                aria-describedby={problem ? `${fieldId}-error` : undefined}
                onChange={(event) => {
                  setTyped(event.target.value)
                  setProblem(null)
                }}
              />
            </span>
            <Button type="submit" variant="primary" size="lg" disabled={busy}>
              {busy ? t.saving : t.save}
            </Button>
          </>
        ) : null}
      </div>
      {problem ? (
        <p id={`${fieldId}-error`} className="e-field-error" role="alert">
          {problem}
        </p>
      ) : null}
      <Band band={pay.band} value={records ? parseMoney(typed) : null} />
      {records ? null : (
        <p className="pr-muted">
          {recorded
            ? t.recorded
            : effectiveDate
              ? interpolate(t.later, { date: formatCalendarDate(effectiveDate) })
              : t.waiting}
        </p>
      )}
    </form>
  )
}

export function PayPanel({
  requestId,
  step,
  effectiveDate,
  onSaved,
}: {
  requestId: string
  step: StepView | undefined
  effectiveDate: string | null
  onSaved: () => void
}) {
  const { resource, reload } = useReloadable(() => (signal) => loadPay(requestId, signal))
  return (
    <section className="pr-block" aria-label={t.label}>
      <PayLock />
      {resource.status === 'loading' ? (
        <i className="sk-bone pr-pay-bone" aria-hidden="true" />
      ) : resource.status === 'error' ? (
        <p className="e-field-error" role="alert">
          {t.failed}
        </p>
      ) : (
        <PayFields
          pay={resource.data}
          step={step}
          effectiveDate={effectiveDate}
          save={async (salary) => {
            await saveSalary(requestId, salary)
            reload()
            onSaved()
          }}
        />
      )}
    </section>
  )
}
