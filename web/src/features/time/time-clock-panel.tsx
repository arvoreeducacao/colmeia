import { ArrowSquareOut, CaretRight, CheckCircle, Clock, Receipt as ReceiptIcon } from '@phosphor-icons/react'
import { useState } from 'react'
import { Link } from 'react-router'
import { interpolate } from '../../i18n/format.js'
import { Button } from '../../ui/button.js'
import { ConfirmPopover } from '../../ui/confirm-popover.js'
import { EmptyState } from '../../ui/empty-state.js'
import { ClockRequestError, type Me, type PunchResult, punch, type Receipt } from './clock-api.js'
import { clockText } from './clock-messages.js'
import {
  balanceSentence,
  externalMonthSentence,
  leadLine,
  type PunchAction,
  punchActions,
  punchLabel,
} from './clock-view.js'
import { dayAndMonth, formatDuration, formatDurationLong, localTimeOf, longDate } from './format.js'
import { ReceiptDialog, recordNumber } from './receipt-dialog.js'

const t = clockText.me

export function ClockOff({ me }: { me: Me }) {
  if (me.enabled && !me.required) {
    const external = me.source === 'external'
    const waiting = external && !me.sourceRead
    return (
      <div className="ck-empty">
        <EmptyState
          icon={Clock}
          title={waiting ? t.off.waitingTitle : t.off.notRequiredTitle}
          text={
            waiting ? t.off.waitingText : external ? t.off.notRequiredTextExternal : t.off.notRequiredText
          }
        />
      </div>
    )
  }
  const starts = me.startsOn && me.startsOn > me.date ? me.startsOn : null
  const external = me.source === 'external'
  const off = external
    ? { title: t.off.offTitleExternal, text: t.off.offTextExternal }
    : { title: t.off.offTitle, text: t.off.offText }
  return (
    <div className="ck-empty">
      <EmptyState
        icon={Clock}
        title={starts ? interpolate(t.off.startsTitle, { date: dayAndMonth(starts) }) : off.title}
        text={starts ? (external ? t.off.startsTextExternal : t.off.startsText) : off.text}
      />
    </div>
  )
}

type Done = { result: PunchResult; time: string }

function errorText(error: unknown): string {
  const code = error instanceof ClockRequestError ? error.code : 'unknown'
  return code in t.errors ? t.errors[code as keyof typeof t.errors] : t.errors.unknown
}

function PunchButton({
  action,
  primary,
  busy,
  open,
  error,
  onOpen,
  onConfirm,
}: {
  action: PunchAction
  primary: boolean
  busy: boolean
  open: boolean
  error: string | null
  onOpen: (open: boolean) => void
  onConfirm: () => void
}) {
  const label = t.actions[action]
  return (
    <ConfirmPopover
      open={open}
      onOpenChange={onOpen}
      trigger={
        <Button variant={primary ? 'primary' : 'default'} size="lg" className="ck-punch-btn">
          {label}
        </Button>
      }
      title={interpolate(t.confirm.title, { action: label, time: localTimeOf(new Date().toISOString()) })}
      text={t.confirm.text}
      confirmLabel={t.confirm.yes}
      cancelLabel={t.confirm.no}
      busy={busy}
      error={error}
      onConfirm={onConfirm}
    />
  )
}

export function TimeClockPanel({ me, worker, onChanged }: { me: Me; worker: string; onChanged: () => void }) {
  const [open, setOpen] = useState<PunchAction | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<Done | null>(null)
  const [receipt, setReceipt] = useState<Receipt | null>(null)
  if (!me.enabled || !me.required || !me.today) return <ClockOff me={me} />
  const today = me.today
  const times = today.punches.map((item) => item.time)
  const actions = punchActions(today.status, today.punches.length)
  const confirm = async () => {
    setBusy(true)
    setError(null)
    try {
      const result = await punch(today.status)
      setDone({ result, time: result.receipt?.time ?? localTimeOf(new Date().toISOString()) })
      setOpen(null)
      onChanged()
    } catch (failure) {
      setError(errorText(failure))
      if (failure instanceof ClockRequestError && failure.code === 'status_changed') onChanged()
    } finally {
      setBusy(false)
    }
  }
  const button = (action: PunchAction | null, primary: boolean) =>
    action ? (
      <PunchButton
        action={action}
        primary={primary}
        busy={busy}
        open={open === action}
        error={open === action ? error : null}
        onOpen={(next) => {
          setError(null)
          setOpen(next ? action : null)
        }}
        onConfirm={() => void confirm()}
      />
    ) : null
  const live = today.status === 'working' || today.status === 'on_break'
  return (
    <div className="ck-me">
      <p className="ck-eyebrow">{longDate(me.date)}</p>
      <p className="ck-lead">{leadLine(today.status, times)}</p>

      <section className="ck-punch" aria-label={t.heading}>
        <p className="ck-big">
          <span className="e-num ck-big-num">{formatDuration(today.workedMinutes)}</span>
          <span className="ck-big-note">{t.workedToday}</span>
        </p>
        {me.source === 'external' ? (
          <>
            {me.punchUrl ? (
              <div className="ck-punch-actions">
                <a
                  className="e-btn e-btn-primary e-btn-lg ck-punch-btn"
                  href={me.punchUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  {t.external.open}
                  <ArrowSquareOut weight="bold" aria-hidden="true" />
                </a>
              </div>
            ) : null}
            <p className="ck-muted">{t.external.note}</p>
          </>
        ) : (
          <div className="ck-punch-actions">
            {button(actions.primary, true)}
            {button(actions.secondary, actions.primary === null)}
          </div>
        )}
        <div role="status" className="ck-done">
          {done ? (
            <>
              <CheckCircle weight="bold" aria-hidden="true" />
              <span>{interpolate(t.registered[done.result.kind], { time: done.time })}</span>
              {done.result.receipt ? (
                <Button variant="tertiary" size="sm" onClick={() => setReceipt(done.result.receipt)}>
                  {t.seeReceipt}
                </Button>
              ) : null}
            </>
          ) : null}
        </div>
      </section>

      <section className="ck-group" aria-labelledby="ck-today">
        <h3 className="ck-group-title" id="ck-today">
          {t.today}
        </h3>
        {today.punches.length === 0 ? (
          <p className="ck-muted">{t.noPunches}</p>
        ) : (
          <ol className="ck-timeline">
            {today.punches.map((item, index) => (
              <li key={item.id} className="ck-tl-row">
                <span className="ck-tl-dot" aria-hidden="true" />
                <time className="e-num ck-tl-time">{item.time}</time>
                <span className="ck-tl-label">
                  {t.labels[punchLabel(index, today.punches.length, today.status)]}
                  {item.channel === 'adjustment' ? <span className="ck-muted"> · {t.adjusted}</span> : null}
                </span>
                {item.receipt ? (
                  <Button variant="tertiary" size="sm" onClick={() => setReceipt(item.receipt)}>
                    <ReceiptIcon weight="bold" aria-hidden="true" />
                    {interpolate(t.receipt, { number: recordNumber(item.receipt.recordNumber) })}
                  </Button>
                ) : (
                  <span />
                )}
              </li>
            ))}
            {live ? (
              <li className="ck-tl-row is-now">
                <span className="ck-tl-dot" aria-hidden="true" />
                <span className="ck-tl-time">{t.now}</span>
                <span className="ck-tl-label">{t.nowLabel[today.status as 'working' | 'on_break']}</span>
                <span className="ck-muted e-num">
                  {today.status === 'working' ? formatDurationLong(today.workedMinutes) : ''}
                </span>
              </li>
            ) : null}
          </ol>
        )}
      </section>

      <section className="ck-group" aria-labelledby="ck-balance">
        <h3 className="ck-group-title" id="ck-balance">
          {me.balance ? t.balance : t.thisMonth}
        </h3>
        <p className="ck-sentence">{me.balance ? balanceSentence(me) : externalMonthSentence(me)}</p>
        <Link to="/me/time-clock/month" className="ck-link">
          {t.seeMirror}
          <CaretRight weight="bold" aria-hidden="true" />
        </Link>
      </section>

      <ReceiptDialog
        receipt={receipt}
        employer={me.employer}
        worker={worker}
        onClose={() => setReceipt(null)}
      />
    </div>
  )
}
