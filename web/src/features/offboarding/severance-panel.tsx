import { useId, useState } from 'react'
import { formatCalendarDate, interpolate } from '../../i18n/format.js'
import { AiMark } from '../../ui/ai.js'
import { Button } from '../../ui/button.js'
import { DatePicker } from '../../ui/date-picker.js'
import { Input, Textarea } from '../../ui/input.js'
import { Select } from '../../ui/select.js'
import { StatusDot } from '../../ui/status-dot.js'
import { rejectStep, runStep, type StepView } from '../admission/api.js'
import { formatClock } from '../recruiting/format.js'
import { correctExit, type ExitPatch, exitTypes, type Notice, type OffboardingDetails } from './api.js'
import { messages } from './messages.js'
import { firstName, noticeLabel, noticeTotal, payByWhen, splitHint } from './view.js'

const t = messages.severance

type Mode = 'idle' | 'confirming' | 'adjusting' | 'busy'

export type SeveranceActions = {
  validate: () => Promise<unknown>
  askAdjust: (text: string) => Promise<unknown>
  correct: (patch: ExitPatch) => Promise<unknown>
}

export const severanceActions = (requestId: string, stepKey: string): SeveranceActions => ({
  validate: () => runStep(requestId, stepKey, 'approve'),
  askAdjust: (text) => rejectStep(requestId, stepKey, text),
  correct: (patch) => correctExit(requestId, patch),
})

function Facts({
  details,
  today,
  waiting,
}: {
  details: OffboardingDetails
  today: string
  waiting: boolean
}) {
  const due = details.payBy ? payByWhen(details.payBy, today) : null
  return (
    <dl className="of-facts">
      <div>
        <dt>{t.exitType}</dt>
        <dd>{details.exitType ?? '—'}</dd>
      </div>
      <div>
        <dt>{t.lastDay}</dt>
        <dd>{details.lastDay ? formatCalendarDate(details.lastDay) : '—'}</dd>
      </div>
      <div>
        <dt>{t.notice}</dt>
        <dd>{details.notice ? noticeLabel(details.notice) : '—'}</dd>
      </div>
      <div>
        <dt>{t.payBy}</dt>
        <dd>
          {due && waiting ? <StatusDot status={due.late ? 'risk' : 'warn'} /> : null}
          {details.payBy ? formatCalendarDate(details.payBy) : '—'}
          {due && waiting ? <span className="of-facts-when">, {due.when}</span> : null}
        </dd>
      </div>
    </dl>
  )
}

function Items({ details, draft }: { details: OffboardingDetails; draft: boolean }) {
  const id = useId()
  return (
    <section className={draft ? 'of-items is-draft' : 'of-items'} aria-labelledby={id}>
      {draft ? (
        <p className="of-items-tag">
          <AiMark />
          {t.byAi}
        </p>
      ) : null}
      <h4 id={id}>{t.items}</h4>
      <ul>
        {details.severance.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
      {draft ? <p className="of-items-basis">{t.basis}</p> : null}
    </section>
  )
}

function FixForm({
  details,
  onSave,
}: {
  details: OffboardingDetails
  onSave: (patch: ExitPatch) => Promise<void>
}) {
  const id = useId()
  const f = t.fix
  const known = exitTypes.find((type) => type === details.exitType) ?? exitTypes[0]
  const [exitType, setExitType] = useState<(typeof exitTypes)[number]>(known)
  const [kind, setKind] = useState<Notice['kind']>(details.notice?.kind ?? 'paid')
  const [days, setDays] = useState(String(details.notice ? noticeTotal(details.notice) : 30))
  const [lastDay, setLastDay] = useState(details.lastDay ?? '')
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const save = async () => {
    setBusy(true)
    setFailed(false)
    try {
      const count = kind === 'none' ? 0 : Math.max(0, Math.min(90, Number.parseInt(days, 10) || 0))
      await onSave({ exitType, notice: { kind, days: count }, ...(lastDay ? { lastDay } : {}) })
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }
  return (
    <form
      className="of-fix"
      aria-labelledby={`${id}-title`}
      onSubmit={(event) => {
        event.preventDefault()
        void save()
      }}
    >
      <h4 id={`${id}-title`}>{f.title}</h4>
      <div className="of-fix-grid">
        <Select
          size="sm"
          label={f.exitType}
          options={exitTypes.map((type) => ({ value: type, label: type }))}
          value={exitType}
          onChange={setExitType}
        />
        <Select
          size="sm"
          label={f.noticeKind}
          options={(['worked', 'paid', 'none'] as const).map((value) => ({ value, label: f.kinds[value] }))}
          value={kind}
          onChange={setKind}
        />
        <label className="e-field" htmlFor={`${id}-days`}>
          <span className="e-label">{f.noticeDays}</span>
          <Input
            id={`${id}-days`}
            size="sm"
            type="number"
            min={0}
            max={90}
            value={kind === 'none' ? '0' : days}
            disabled={kind === 'none'}
            onChange={(event) => setDays(event.target.value)}
            aria-describedby={kind === 'worked' ? `${id}-split` : undefined}
          />
          {kind === 'worked' ? (
            <span id={`${id}-split`} className="of-hint" aria-live="polite">
              {splitHint(Number.parseInt(days, 10) || 0, details.maxWorkedNotice)}
            </span>
          ) : null}
        </label>
        <DatePicker
          label={f.lastDay}
          size="sm"
          value={lastDay || null}
          onChange={(value) => setLastDay(value ?? '')}
        />
      </div>
      <div className="of-actions">
        <Button type="submit" size="sm" variant="primary" disabled={busy}>
          {busy ? t.working : f.save}
        </Button>
        {failed ? (
          <p className="adm-error" role="alert">
            {t.failed}
          </p>
        ) : null}
      </div>
    </form>
  )
}

export function SeverancePanel({
  step,
  details,
  today,
  peopleTeam,
  actions,
  onChanged,
  now = () => new Date(),
  initialMode = 'idle',
}: {
  step: StepView
  details: OffboardingDetails
  today: string
  peopleTeam: boolean
  actions: SeveranceActions
  onChanged: () => void
  now?: () => Date
  initialMode?: Mode
}) {
  const id = useId()
  const [mode, setMode] = useState<Mode>(initialMode)
  const [text, setText] = useState('')
  const [empty, setEmpty] = useState(false)
  const [failed, setFailed] = useState(false)
  const [done, setDone] = useState<string | null>(null)
  const waiting = step.status === 'awaiting_approval'
  const deciding = waiting && step.canDecide
  const run = async (action: () => Promise<unknown>, after: string) => {
    setMode('busy')
    setFailed(false)
    try {
      await action()
      setDone(after)
      setMode('idle')
      onChanged()
    } catch {
      setFailed(true)
      setMode(text ? 'adjusting' : 'confirming')
    }
  }
  const time = () => formatClock(now())
  const payBy = details.payBy ? formatCalendarDate(details.payBy) : ''

  if (details.adjust && step.status === 'waiting') {
    return (
      <div className="of-panel">
        <Facts details={details} today={today} waiting={false} />
        <div className="of-asked">
          <b>{t.asked}</b>
          <q>{details.adjust}</q>
          <span className="e-muted">{t.waitingPeople}</span>
        </div>
        {peopleTeam ? (
          <FixForm
            details={details}
            onSave={async (patch) => {
              await actions.correct(patch)
              onChanged()
            }}
          />
        ) : null}
      </div>
    )
  }

  return (
    <div className="of-panel">
      <Facts details={details} today={today} waiting={waiting} />
      <Items details={details} draft={waiting} />
      {done ? (
        <p className="of-done e-fresh" role="status">
          {done}
        </p>
      ) : null}
      {deciding && mode === 'adjusting' ? (
        <form
          className="of-adjust"
          onSubmit={(event) => {
            event.preventDefault()
            if (!text.trim()) {
              setEmpty(true)
              return
            }
            void run(() => actions.askAdjust(text.trim()), interpolate(t.adjustSent, { time: time() }))
          }}
        >
          <label className="e-field" htmlFor={`${id}-adjust`}>
            <span className="e-label">{t.adjustLabel}</span>
            <Textarea
              id={`${id}-adjust`}
              rows={3}
              maxLength={2000}
              value={text}
              aria-invalid={empty || undefined}
              aria-describedby={`${id}-adjust-hint`}
              onChange={(event) => {
                setText(event.target.value)
                if (event.target.value.trim()) setEmpty(false)
              }}
            />
          </label>
          {empty ? (
            <p className="adm-error" role="alert">
              {t.adjustEmpty}
            </p>
          ) : null}
          <p id={`${id}-adjust-hint`} className="of-hint">
            {t.adjustHint}
          </p>
          <div className="of-actions">
            <Button type="submit" size="sm" variant="primary">
              {t.adjustSend}
            </Button>
            <Button size="sm" variant="quiet" onClick={() => setMode('idle')}>
              {t.cancel}
            </Button>
          </div>
        </form>
      ) : null}
      {deciding && (mode === 'confirming' || (mode === 'busy' && !text)) ? (
        <div className="of-actions">
          <span className="of-confirm" role="status">
            {interpolate(t.confirm, { name: firstName(details.person.name), date: payBy })}
          </span>
          <Button
            size="sm"
            variant="primary"
            disabled={mode === 'busy'}
            onClick={() =>
              void run(actions.validate, interpolate(t.validated, { time: time(), date: payBy }))
            }
          >
            {mode === 'busy' ? t.working : t.confirmYes}
          </Button>
          <Button size="sm" variant="quiet" disabled={mode === 'busy'} onClick={() => setMode('idle')}>
            {t.cancel}
          </Button>
        </div>
      ) : null}
      {deciding && mode === 'idle' && !done ? (
        <div className="of-actions">
          <Button size="sm" variant="primary" onClick={() => setMode('confirming')}>
            {t.validate}
          </Button>
          <Button size="sm" onClick={() => setMode('adjusting')}>
            {t.adjust}
          </Button>
        </div>
      ) : null}
      {failed ? (
        <p className="adm-error" role="alert">
          {t.failed}
        </p>
      ) : null}
    </div>
  )
}
