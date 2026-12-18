import { interpolate } from '../../i18n/format.js'
import { Button } from '../../ui/button.js'
import { Dialog } from '../../ui/dialog.js'
import type { Employer, Receipt } from './clock-api.js'
import { clockText } from './clock-messages.js'
import { numericDate } from './format.js'

const t = clockText.receipt

export function recordNumber(value: number): string {
  return String(value).padStart(6, '0')
}

export function ReceiptBody({
  receipt,
  employer,
  worker,
}: {
  receipt: Receipt
  employer: Employer | null
  worker: string
}) {
  const rows: [string, string, string?][] = [
    ...(employer
      ? ([
          [t.employer, employer.name],
          [t.taxId, employer.taxId, 'e-num'],
        ] as [string, string, string?][])
      : []),
    [t.worker, worker],
    [t.at, interpolate(t.atValue, { date: numericDate(receipt.date), time: receipt.time }), 'e-num'],
    [t.number, recordNumber(receipt.recordNumber), 'e-num'],
    [t.where, t.channels[receipt.channel]],
    [t.code, receipt.code, 'ck-mono'],
  ]
  return (
    <dl className="ck-receipt">
      {rows.map(([term, value, className]) => (
        <div key={term}>
          <dt>{term}</dt>
          <dd className={className}>{value}</dd>
        </div>
      ))}
    </dl>
  )
}

export function ReceiptDialog({
  receipt,
  employer,
  worker,
  onClose,
}: {
  receipt: Receipt | null
  employer: Employer | null
  worker: string
  onClose: () => void
}) {
  return (
    <Dialog open={receipt !== null} title={t.title} onClose={onClose} className="ck-dialog-narrow">
      {receipt ? <ReceiptBody receipt={receipt} employer={employer} worker={worker} /> : null}
      <div className="ck-dialog-actions">
        <Button onClick={onClose}>{t.close}</Button>
      </div>
    </Dialog>
  )
}
