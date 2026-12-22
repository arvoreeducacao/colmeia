import { useId, useState } from 'react'
import { z } from 'zod'
import { ApiError } from '../../api/fetch-json.js'
import { interpolate, plural } from '../../i18n/format.js'
import { AlertDialog } from '../../ui/alert-dialog.js'
import { Button } from '../../ui/button.js'
import { localToday } from '../../ui/date.js'
import { DatePicker } from '../../ui/date-picker.js'
import { Textarea } from '../../ui/input.js'
import { messages } from './messages.js'

const text = messages.myTeam.offboard

export const MAX_OFFBOARDINGS = 30
export const MIN_REASON = 3

const resultSchema = z.object({
  created: z.array(z.object({ personId: z.string(), requestId: z.string() })),
  failed: z.array(z.object({ personId: z.string(), error: z.string() })),
})
export type OffboardingResult = z.infer<typeof resultSchema>

export async function requestOffboardings(
  personIds: readonly string[],
  reason: string,
  lastDay: string,
  fetcher: typeof fetch = fetch,
): Promise<OffboardingResult> {
  const path = '/api/offboarding/requests'
  const response = await fetcher(path, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { accept: 'application/json', 'content-type': 'application/json' },
    body: JSON.stringify({ personIds, text: reason, lastDay }),
  })
  if (!response.ok) throw new ApiError(response.status, path)
  return resultSchema.parse(await response.json())
}

export type Outcome = { at: string; created: number; failedNames: string[] }

export function outcomeLines(outcome: Outcome): string[] {
  const lines: string[] = []
  if (outcome.created > 0) {
    lines.push(interpolate(plural(outcome.created, text.done), { time: outcome.at }))
  }
  if (outcome.failedNames.length > 0) {
    lines.push(interpolate(text.failed, { names: outcome.failedNames.join(', ') }))
  }
  return lines
}

const hourOf = (date: Date) =>
  date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' })

export function OffboardingBar({
  chosen,
  names,
  onCancel,
  onDone,
}: {
  chosen: readonly string[]
  names: Record<string, string>
  onCancel: () => void
  onDone: (outcome: Outcome) => void
}) {
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [lastDay, setLastDay] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [missing, setMissing] = useState(false)
  const [noDay, setNoDay] = useState(false)
  const [nudge, setNudge] = useState(false)
  const fieldId = useId()
  const errorId = `${fieldId}-error`
  const count = chosen.length
  const confirm = async () => {
    const short = reason.trim().length < MIN_REASON
    setMissing(short)
    setNoDay(lastDay === null)
    if (short || lastDay === null) return
    setBusy(true)
    setError(null)
    try {
      const result = await requestOffboardings(chosen, reason.trim(), lastDay)
      setOpen(false)
      setReason('')
      setLastDay(null)
      onDone({
        at: hourOf(new Date()),
        created: result.created.length,
        failedNames: result.failed.map((item) => names[item.personId] ?? item.personId),
      })
    } catch {
      setError(text.dialog.error)
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="mt-offboard-bar" aria-label={text.barLabel}>
      <span className="mt-offboard-count e-num" aria-live="polite">
        {count === 0 ? (nudge ? text.pickFirst : text.pick) : plural(count, text.chosen)}
      </span>
      <Button size="sm" variant="quiet" onClick={onCancel}>
        {text.cancel}
      </Button>
      <Button
        size="sm"
        variant="primary"
        onClick={() => {
          if (count === 0) {
            setNudge(true)
            return
          }
          setNudge(false)
          setOpen(true)
        }}
      >
        {text.request}
      </Button>
      <AlertDialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next)
          if (!next) {
            setError(null)
            setMissing(false)
            setNoDay(false)
          }
        }}
        title={plural(count, text.dialog.title)}
        text={text.dialog.text}
        confirmLabel={plural(count, text.dialog.confirm)}
        cancelLabel={text.dialog.cancel}
        busy={busy}
        error={error}
        onConfirm={confirm}
      >
        <ul className="mt-offboard-names">
          {chosen.map((id) => (
            <li key={id}>{names[id] ?? id}</li>
          ))}
        </ul>
        <DatePicker
          className="mt-offboard-day"
          label={text.dialog.lastDayLabel}
          error={noDay ? text.dialog.lastDayMissing : undefined}
          min={localToday()}
          value={lastDay}
          onChange={(day) => {
            setLastDay(day)
            if (day) setNoDay(false)
          }}
        />
        <label className="e-label" htmlFor={fieldId}>
          {text.dialog.reasonLabel}
        </label>
        <Textarea
          id={fieldId}
          rows={3}
          maxLength={4000}
          value={reason}
          placeholder={text.dialog.reasonPlaceholder}
          aria-invalid={missing ? true : undefined}
          aria-describedby={missing ? errorId : undefined}
          onChange={(event) => {
            setReason(event.target.value)
            if (missing && event.target.value.trim().length >= MIN_REASON) setMissing(false)
          }}
        />
        {missing ? (
          <p id={errorId} className="e-field-error" role="alert">
            {text.dialog.reasonMissing}
          </p>
        ) : null}
      </AlertDialog>
    </section>
  )
}
