import { Plus, X } from '@phosphor-icons/react'
import { type FormEvent, useId, useRef, useState } from 'react'
import { interpolate } from '../../i18n/format.js'
import { Button } from '../../ui/button.js'
import { Dialog } from '../../ui/dialog.js'
import { Textarea } from '../../ui/input.js'
import { RadioGroup } from '../../ui/radio-group.js'
import { TimeInput } from '../../ui/time-input.js'
import { type AdjustmentKind, ClockRequestError, type MirrorDay, requestAdjustment } from './clock-api.js'
import { clockText } from './clock-messages.js'
import { localTimeOf, longDate, todayIn } from './format.js'

const t = clockText.adjust
const maxTimes = 4
const maxReason = 500

export type AdjustmentDraft = { kind: AdjustmentKind; times: (string | null)[]; reason: string }

export type DraftProblems = { times: (string | null)[]; reason: string | null }

export function checkDraft(
  draft: AdjustmentDraft,
  day: Pick<MirrorDay, 'date' | 'punches'>,
  now: { date: string; time: string },
): DraftProblems | null {
  const existing = new Set(day.punches.map((punch) => punch.time))
  const seen = new Set<string>()
  const times =
    draft.kind === 'missing_punch'
      ? draft.times.map((time) => {
          if (!time) return t.errors.time
          if (existing.has(time) || seen.has(time)) return t.errors.duplicate
          seen.add(time)
          if (day.date === now.date && time > now.time) return t.errors.future
          return null
        })
      : draft.times.map(() => null)
  const reason = draft.reason.trim()
  const reasonProblem = reason.length === 0 || reason.length > maxReason ? t.errors.reason : null
  return times.some(Boolean) || reasonProblem ? { times, reason: reasonProblem } : null
}

function startingTimes(day: MirrorDay): (string | null)[] {
  return day.punches.length === 0 ? [null, null] : [null]
}

export function AdjustmentDialog({
  day,
  onClose,
  onSent,
}: {
  day: MirrorDay | null
  onClose: () => void
  onSent: () => void
}) {
  return (
    <Dialog
      open={day !== null}
      title={t.title}
      description={
        day
          ? `${longDate(day.date)} · ${day.punches.length ? day.punches.map((punch) => punch.time).join(' · ') : t.noPunches}`
          : undefined
      }
      onClose={onClose}
      className="ck-dialog"
    >
      {day ? <AdjustmentForm key={day.date} day={day} onClose={onClose} onSent={onSent} /> : null}
    </Dialog>
  )
}

function AdjustmentForm({
  day,
  onClose,
  onSent,
}: {
  day: MirrorDay
  onClose: () => void
  onSent: () => void
}) {
  const id = useId()
  const [kind, setKind] = useState<AdjustmentKind>('missing_punch')
  const [rows, setRows] = useState(() => startingTimes(day).map((time, index) => ({ key: index, time })))
  const nextKey = useRef(rows.length)
  const times = rows.map((row) => row.time)
  const [reason, setReason] = useState('')
  const [problems, setProblems] = useState<DraftProblems | null>(null)
  const [state, setState] = useState<'idle' | 'busy'>('idle')
  const [failure, setFailure] = useState<string | null>(null)
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const now = new Date().toISOString()
    const found = checkDraft({ kind, times, reason }, day, { date: todayIn(), time: localTimeOf(now) })
    setProblems(found)
    if (found) return
    setState('busy')
    setFailure(null)
    try {
      const asks = kind === 'missing_punch' ? times : [null]
      for (const time of asks) {
        await requestAdjustment({ date: day.date, kind, time, reason: reason.trim() })
      }
      onSent()
      onClose()
    } catch (error) {
      const code = error instanceof ClockRequestError ? error.code : 'unknown'
      setFailure(code === 'month_closed' ? t.errors.month_closed : t.errors.unknown)
      setState('idle')
    }
  }
  return (
    <form className="ck-form" onSubmit={(event) => void submit(event)} noValidate>
      <RadioGroup
        label={t.what}
        options={(['missing_punch', 'excused_day'] as const).map((value) => ({
          value,
          label: t.kinds[value],
        }))}
        value={kind}
        onChange={setKind}
      />
      {kind === 'missing_punch' ? (
        <fieldset className="ck-times">
          <legend className="e-label">{t.times}</legend>
          {rows.map((row, index) => (
            <div className="ck-time-row" key={`${id}-${row.key}`}>
              <TimeInput
                label={interpolate(t.time, { n: index + 1 })}
                hideLabel
                value={row.time}
                onChange={(next) =>
                  setRows((current) =>
                    current.map((item, at) => (at === index ? { ...item, time: next } : item)),
                  )
                }
                error={problems?.times[index] ?? undefined}
              />
              {times.length > 1 ? (
                <Button
                  variant="tertiary"
                  size="sm"
                  aria-label={interpolate(t.remove, { n: index + 1 })}
                  onClick={() => setRows((current) => current.filter((_, at) => at !== index))}
                >
                  <X weight="bold" aria-hidden="true" />
                </Button>
              ) : null}
            </div>
          ))}
          {times.length < maxTimes ? (
            <Button
              variant="tertiary"
              size="sm"
              onClick={() => {
                const key = nextKey.current
                nextKey.current += 1
                setRows((current) => [...current, { key, time: null }])
              }}
            >
              <Plus weight="bold" aria-hidden="true" />
              {t.more}
            </Button>
          ) : null}
        </fieldset>
      ) : null}
      <label className="e-field" htmlFor={`${id}-reason`}>
        <span className="e-label">{t.reason}</span>
        <Textarea
          id={`${id}-reason`}
          value={reason}
          maxLength={maxReason}
          rows={3}
          aria-describedby={`${id}-reason-hint`}
          aria-invalid={problems?.reason ? true : undefined}
          onChange={(event) => setReason(event.target.value)}
        />
        <span id={`${id}-reason-hint`} className={problems?.reason ? 'e-field-error' : 'e-field-hint'}>
          {problems?.reason ?? t.reasonHint}
        </span>
      </label>
      {failure ? (
        <p className="e-field-error" role="alert">
          {failure}
        </p>
      ) : null}
      <div className="ck-dialog-actions">
        <span className="ck-muted ck-dialog-note">{t.goesTo}</span>
        <Button onClick={onClose} disabled={state === 'busy'}>
          {t.cancel}
        </Button>
        <Button type="submit" variant="primary" disabled={state === 'busy'}>
          {state === 'busy' ? t.sending : t.send}
        </Button>
      </div>
    </form>
  )
}
