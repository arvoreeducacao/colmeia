import { ClockCounterClockwise, DownloadSimple, PaperPlaneTilt } from '@phosphor-icons/react'
import { useState } from 'react'
import { useResource } from '../../api/use-resource.js'
import { formatCalendarDate, interpolate, plural } from '../../i18n/format.js'
import { Button } from '../../ui/button.js'
import { Dialog } from '../../ui/dialog.js'
import { EmptyState } from '../../ui/empty-state.js'
import { ResourceView } from '../../ui/resource-view.js'
import { loadPayrollSent, type PayrollBatch, payrollSentCsvHref } from './api.js'
import { messages } from './messages.js'
import { PayrollLine, sentClock } from './payroll-panel.js'

const t = messages.timeOff.payroll.history

const localDay = (at: string) => new Date(at).toLocaleDateString('en-CA')

export function PayrollHistoryList({ batches }: { batches: readonly PayrollBatch[] }) {
  if (batches.length === 0)
    return <EmptyState icon={PaperPlaneTilt} title={t.none.title} text={t.none.text} />
  return (
    <ol className="tf-sent">
      {batches.map((batch) => {
        const when = interpolate(t.when, {
          date: formatCalendarDate(localDay(batch.sentAt), 'long'),
          time: sentClock(new Date(batch.sentAt)),
        })
        return (
          <li key={`${batch.sentAt}-${batch.sentBy?.id}`}>
            <div className="tf-sent-head">
              <div>
                <h3 className="tf-payroll-title">{when}</h3>
                <p className="tf-payroll-hint">
                  {plural(batch.items.length, t.count)}
                  {batch.sentBy?.name ? interpolate(t.by, { name: batch.sentBy.name }) : null}
                </p>
              </div>
              <a
                className="e-btn e-btn-default e-btn-sm"
                href={payrollSentCsvHref(batch.sentAt)}
                download
                aria-label={interpolate(t.downloadOf, { when })}
              >
                <DownloadSimple aria-hidden="true" />
                {messages.timeOff.payroll.download}
              </a>
            </div>
            <ul className="tf-payroll-list">
              {batch.items.map((item) => (
                <PayrollLine key={item.id} item={item} />
              ))}
            </ul>
          </li>
        )
      })}
    </ol>
  )
}

function PayrollHistoryBody() {
  const resource = useResource(loadPayrollSent)
  return (
    <ResourceView
      resource={resource}
      loading={t.loading}
      shape="list"
      error={{ ...messages.failure, title: t.failed }}
    >
      {(data) => <PayrollHistoryList batches={data.batches} />}
    </ResourceView>
  )
}

export function PayrollHistory() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button variant="quiet" onClick={() => setOpen(true)}>
        <ClockCounterClockwise aria-hidden="true" />
        {t.open}
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title={t.title} description={t.description}>
        {open ? <PayrollHistoryBody /> : null}
      </Dialog>
    </>
  )
}
