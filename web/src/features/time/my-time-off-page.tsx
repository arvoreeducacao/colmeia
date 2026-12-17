import { Plus } from '@phosphor-icons/react'
import { useState } from 'react'
import { interpolate, plural } from '../../i18n/format.js'
import { PageHeader } from '../../shell/page-header.js'
import { Button } from '../../ui/button.js'
import { Chip } from '../../ui/chip.js'
import { ResourceView } from '../../ui/resource-view.js'
import { cancelTimeOff, loadBoard, loadMine, type MyTimeOff } from './api.js'
import { dayMonth, rangeLabel, todayIn } from './format.js'
import { messages } from './messages.js'
import { TimeOffBoard } from './time-off-board.js'
import { TimeOffForm } from './time-off-form.js'
import { useReloadable } from './use-reloadable.js'

const t = messages.mine

export function MyRequests({ mine, onChanged }: { mine: MyTimeOff; onChanged: () => void }) {
  const [failed, setFailed] = useState(false)
  const cancel = async (id: string) => {
    setFailed(false)
    try {
      await cancelTimeOff(id)
      onChanged()
    } catch {
      setFailed(true)
    }
  }
  return (
    <div className="tm-top">
      <section className="e-card tm-card" aria-labelledby="tm-requests">
        <h2 className="e-h2" id="tm-requests">
          {t.yours}
        </h2>
        {mine.requests.length === 0 ? (
          <p className="e-muted">{t.none}</p>
        ) : (
          <ul className="tm-list">
            {mine.requests.map((request) => (
              <li key={request.id} className="tm-row">
                <div className="tm-what">
                  <b>{request.kind === 'vacation' ? messages.form.vacation : messages.form.dayOff}</b>
                  <span className="e-muted">{rangeLabel(request.startDate, request.endDate)}</span>
                </div>
                <Chip outlined={request.status !== 'approved'}>{t.status[request.status]}</Chip>
                {request.status === 'pending' ? (
                  <Button size="sm" variant="quiet" onClick={() => void cancel(request.id)}>
                    {t.cancel}
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {failed ? (
          <p className="tf-error" role="alert">
            {messages.timeOff.decisionFailed}
          </p>
        ) : null}
      </section>
      <section className="e-card tm-card" aria-labelledby="tm-balance">
        <h2 className="e-h2" id="tm-balance">
          {t.balance}
        </h2>
        {mine.periods.length === 0 ? (
          <p className="e-muted">{t.noBalance}</p>
        ) : (
          <ul className="tm-list">
            {mine.periods.map((period) => (
              <li key={period.acquiredFrom} className="tm-row">
                <b className="e-num">{plural(period.remainingDays, messages.timeOff.remaining)}</b>
                <span className="e-muted tm-until">
                  {interpolate(messages.timeOff.until, { date: dayMonth(period.deadline) })}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}

export function MyTimeOffPage() {
  const [asking, setAsking] = useState(false)
  const mine = useReloadable(() => loadMine)
  const board = useReloadable(() => loadBoard({ scope: 'mine' }))
  const refresh = () => {
    mine.reload()
    board.reload()
  }
  return (
    <>
      <PageHeader
        title={messages.timeOff.title}
        actions={
          asking ? null : (
            <Button variant="primary" onClick={() => setAsking(true)}>
              <Plus aria-hidden="true" />
              {messages.timeOff.ask}
            </Button>
          )
        }
      />
      <div className="e-body tm">
        {asking ? (
          <TimeOffForm
            today={todayIn()}
            onClose={() => setAsking(false)}
            onSent={() => {
              setAsking(false)
              refresh()
            }}
          />
        ) : null}
        <ResourceView
          resource={mine.resource}
          loading={messages.loading}
          shape="panels"
          error={{ ...messages.failure, title: messages.timeOff.loadError }}
        >
          {(data) => <MyRequests mine={data} onChanged={refresh} />}
        </ResourceView>
        <h2 className="e-h2">{t.team}</h2>
        <ResourceView
          resource={board.resource}
          loading={messages.loading}
          shape="detail"
          error={{ ...messages.failure, title: messages.timeOff.loadError }}
        >
          {(data) => <TimeOffBoard board={data} onDecided={refresh} />}
        </ResourceView>
      </div>
    </>
  )
}
