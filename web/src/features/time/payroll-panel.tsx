import { DownloadSimple } from '@phosphor-icons/react'
import { useState } from 'react'
import { formatCalendarDate, interpolate, plural } from '../../i18n/format.js'
import { Button } from '../../ui/button.js'
import { StatusDot } from '../../ui/status-dot.js'
import { markSentToPayroll, type PayrollList, payrollCsvHref } from './api.js'
import { messages } from './messages.js'

const t = messages.timeOff.payroll
const kinds = { vacation: 'férias', day_off: 'folga' } as const

const answers = (item: PayrollList['items'][number]) => {
  if (item.kind !== 'vacation' || item.sellDays === null) return ''
  const sell = item.sellDays ? t.sells : t.keeps
  return item.thirteenthAdvance ? ` · ${sell} · ${t.advance}` : ` · ${sell}`
}

export const sentClock = (date: Date) =>
  date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })

export function PayrollLine({ item }: { item: PayrollList['items'][number] }) {
  return (
    <li>
      <span className="tf-payroll-name">{item.person.name}</span>
      <span className="e-muted">
        {kinds[item.kind]} · {formatCalendarDate(item.startDate)} a {formatCalendarDate(item.endDate)} ·{' '}
        {plural(item.days, messages.timeOff.payrollDays)}
        {answers(item)}
      </span>
    </li>
  )
}

export function PayrollPanel({
  list,
  onMarked,
  mark = markSentToPayroll,
  confirmingAtStart = false,
}: {
  list: PayrollList
  onMarked: () => void
  mark?: (ids: readonly string[]) => Promise<{ sent: number }>
  confirmingAtStart?: boolean
}) {
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState(confirmingAtStart)
  const [failed, setFailed] = useState(false)
  const [marked, setMarked] = useState<{ count: number; at: Date } | null>(null)
  const { items } = list
  if (items.length === 0) {
    return marked ? (
      <p className="tf-payroll-done e-fresh" role="status">
        {interpolate(plural(marked.count, t.marked), { time: sentClock(marked.at) })}
      </p>
    ) : null
  }
  const send = async () => {
    setBusy(true)
    setFailed(false)
    try {
      const { sent } = await mark(items.map((item) => item.id))
      setMarked({ count: sent, at: new Date() })
      setConfirming(false)
      onMarked()
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="tf-payroll" aria-labelledby="tf-payroll-title">
      <h2 id="tf-payroll-title" className="tf-payroll-title">
        <StatusDot status="warn" />
        {plural(items.length, t.title)}
      </h2>
      <p className="tf-payroll-hint">{plural(items.length, t.hint)}</p>
      <ul className="tf-payroll-list">
        {items.map((item) => (
          <PayrollLine key={item.id} item={item} />
        ))}
      </ul>
      <div className="tf-payroll-actions">
        {confirming ? (
          <>
            <span className="tf-payroll-confirm" role="status">
              {plural(items.length, t.confirm)}
            </span>
            <Button variant="primary" size="sm" disabled={busy} onClick={() => void send()}>
              {busy ? t.marking : t.confirmYes}
            </Button>
            <Button size="sm" variant="quiet" disabled={busy} onClick={() => setConfirming(false)}>
              {t.confirmNo}
            </Button>
          </>
        ) : (
          <>
            <a className="e-btn e-btn-default e-btn-sm" href={payrollCsvHref} download>
              <DownloadSimple aria-hidden="true" />
              {t.download}
            </a>
            <Button variant="primary" size="sm" onClick={() => setConfirming(true)}>
              {plural(items.length, t.mark)}
            </Button>
          </>
        )}
        {failed ? (
          <span className="e-field-error" role="alert">
            {t.failed}
          </span>
        ) : null}
      </div>
    </section>
  )
}
