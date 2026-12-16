import { CaretLeft, CaretRight, PlugsConnected } from '@phosphor-icons/react'
import { useMemo } from 'react'
import { useSearchParams } from 'react-router'
import { useResource } from '../../api/use-resource.js'
import { useSession } from '../../session/session-context.js'
import { PageHeader } from '../../shell/page-header.js'
import { ButtonLink } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { ResourceView } from '../../ui/resource-view.js'
import { loadMonth, type MonthMirror } from './api.js'
import {
  formatBalance,
  formatHours,
  monthLabel,
  shiftMonth,
  shortDate,
  todayIn,
  weekdayIndex,
} from './format.js'
import { messages } from './messages.js'

const t = messages.mirror
const monthPattern = /^\d{4}-\d{2}$/

export function MonthTable({ mirror }: { mirror: MonthMirror }) {
  if (!mirror.connected) {
    return (
      <div className="e-card tc-mirror">
        <EmptyState icon={PlugsConnected} title={t.notConnected.title} text={t.notConnected.text} />
      </div>
    )
  }
  return (
    <div className="e-card tc-mirror">
      <p className="tc-mirror-total">
        {t.balance}
        <b className="e-num tc-sum">{formatBalance(mirror.balanceMinutes)}</b>
      </p>
      <div className="tc-scroll">
        <table className="e-tbl">
          <caption className="e-visually-hidden">{monthLabel(mirror.month)}</caption>
          <thead>
            <tr>
              <th scope="col">{t.columns.day}</th>
              <th scope="col">{t.columns.punches}</th>
              <th scope="col" className="tc-r">
                {t.columns.worked}
              </th>
              <th scope="col" className="tc-r">
                {t.columns.expected}
              </th>
              <th scope="col" className="tc-r">
                {t.columns.balance}
              </th>
            </tr>
          </thead>
          <tbody>
            {mirror.days.map((day) => (
              <tr key={day.date} className={day.dayOff ? 'tc-off' : undefined}>
                <th scope="row" className="tc-day-h">
                  {messages.clock.weekdays[weekdayIndex(day.date)]}, {shortDate(day.date)}
                </th>
                <td className="e-num">
                  {day.punches.length ? day.punches.map((punch) => punch.time).join(' · ') : null}
                </td>
                <td className="e-num tc-r">{day.workedMinutes ? formatHours(day.workedMinutes) : null}</td>
                <td className="e-num tc-r">
                  {day.expectedMinutes ? formatHours(day.expectedMinutes) : null}
                </td>
                <td className="e-num tc-r">
                  {day.incomplete ? (
                    <span className="tc-warn">{t.missing}</span>
                  ) : day.dayOff && !day.workedMinutes ? (
                    <span className="e-muted">{t.holiday}</span>
                  ) : (
                    formatBalance(day.balanceMinutes)
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

export function MonthMirrorPage() {
  const session = useSession()
  const [params] = useSearchParams()
  const current = todayIn().slice(0, 7)
  const asked = params.get('month') ?? ''
  const month = monthPattern.test(asked) ? asked : current
  const personId = session.person.id
  const load = useMemo(() => loadMonth(personId, month), [personId, month])
  const resource = useResource(load)
  const next = shiftMonth(month, 1)
  return (
    <>
      <PageHeader
        title={t.title}
        meta={monthLabel(month)}
        actions={
          <>
            <ButtonLink to={`?month=${shiftMonth(month, -1)}`} aria-label={t.previous}>
              <CaretLeft aria-hidden="true" />
            </ButtonLink>
            {next <= current ? (
              <ButtonLink to={`?month=${next}`} aria-label={t.next}>
                <CaretRight aria-hidden="true" />
              </ButtonLink>
            ) : null}
            <ButtonLink to="/me/time-clock">{t.back}</ButtonLink>
          </>
        }
      />
      <div className="e-body">
        <ResourceView
          resource={resource}
          loading={messages.loading}
          shape="table"
          error={{ ...messages.failure, title: t.loadError }}
        >
          {(mirror) => <MonthTable mirror={mirror} />}
        </ResourceView>
      </div>
    </>
  )
}
