import { HourglassMedium } from '@phosphor-icons/react'
import { useCallback, useState } from 'react'
import { Link } from 'react-router'
import { useResource } from '../../api/use-resource.js'
import { formatCalendarDate, interpolate, plural } from '../../i18n/format.js'
import { useSession } from '../../session/session-context.js'
import { PageHeader } from '../../shell/page-header.js'
import { Avatar } from '../../ui/avatar.js'
import { EmptyState } from '../../ui/empty-state.js'
import { FilterTabs } from '../../ui/filter-tabs.js'
import { HelpTip } from '../../ui/help-tip.js'
import { ResourceView } from '../../ui/resource-view.js'
import { StatusDot } from '../../ui/status-dot.js'
import { type ListFilter, loadProbationList, type ProbationSummary } from './probation-api.js'
import { probationMessages } from './probation-messages.js'
import { situationOf } from './probation-panel.js'

const text = probationMessages.list

const urgency = (period: ProbationSummary) =>
  period.status !== 'open' ? 4 : period.overdue ? 0 : period.risk ? 1 : period.waitingDecision ? 2 : 3

export function sortPeriods(periods: readonly ProbationSummary[]): ProbationSummary[] {
  return [...periods].sort(
    (a, b) =>
      urgency(a) - urgency(b) ||
      (a.current?.dueOn ?? a.endsOn).localeCompare(b.current?.dueOn ?? b.endsOn) ||
      (a.person?.name ?? '').localeCompare(b.person?.name ?? '', 'pt-BR'),
  )
}

export function ProbationTable({
  periods,
  filter,
}: {
  periods: readonly ProbationSummary[]
  filter: ListFilter
}) {
  if (periods.length === 0) {
    const empty = text.empty[filter]
    return <EmptyState look="card" icon={HourglassMedium} title={empty.title} text={empty.text} />
  }
  return (
    <table className="e-tbl pb-list">
      <caption className="e-visually-hidden">{text.caption}</caption>
      <thead>
        <tr>
          <th scope="col">{text.columns.who}</th>
          <th scope="col">{text.columns.day}</th>
          <th scope="col">{text.columns.next}</th>
          <th scope="col">{text.columns.status}</th>
        </tr>
      </thead>
      <tbody>
        {sortPeriods(periods).map((period) => {
          const situation = situationOf(period)
          const meta = [period.person?.positionTitle, period.person?.teamName].filter(Boolean).join(' · ')
          return (
            <tr key={period.id}>
              <td>
                {period.person ? (
                  <Link className="pb-person" to={`/people/${period.person.id}`}>
                    <Avatar name={period.person.name} size="sm" />
                    <span>
                      <b>{period.person.name}</b>
                      {meta ? <small>{meta}</small> : null}
                    </span>
                  </Link>
                ) : (
                  <span className="e-muted">{text.unknownPerson}</span>
                )}
              </td>
              <td className="e-num">
                {period.status === 'open'
                  ? interpolate(text.dayOf, { day: period.day, last: period.lastDay })
                  : formatCalendarDate(period.endsOn)}
              </td>
              <td className="e-num">
                {period.current
                  ? interpolate(text.nextDecision, {
                      day: period.current.day,
                      date: formatCalendarDate(period.current.dueOn),
                    })
                  : text.noNext}
              </td>
              <td>
                <span className="pb-status">
                  <StatusDot status={situation.status} />
                  {situation.label}
                </span>
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

export function ProbationPage() {
  const session = useSession()
  const [filter, setFilter] = useState<ListFilter>('open')
  const load = useCallback((signal: AbortSignal) => loadProbationList('all', session)(signal), [session])
  const resource = useResource(load)
  const openCount =
    resource.status === 'ready'
      ? resource.data.filter((period) => period.status === 'open').length
      : undefined
  const meta = openCount === undefined ? undefined : plural(openCount, text.open)
  return (
    <>
      <PageHeader
        title={text.title}
        meta={
          meta ? (
            <span className="pb-meta">
              {meta}
              <HelpTip label={text.title} text={text.help} side="below" />
            </span>
          ) : undefined
        }
      />
      <div className="e-body pb-body">
        <FilterTabs
          label={text.filter.label}
          tabs={[
            { id: 'open', label: text.filter.open, count: openCount },
            {
              id: 'all',
              label: text.filter.all,
              count: resource.status === 'ready' ? resource.data.length : undefined,
            },
          ]}
          value={filter}
          onChange={setFilter}
          countsLoading={resource.status === 'loading'}
        />
        <ResourceView resource={resource} loading={text.loading} shape="table" rows={3} error={text.failure}>
          {(periods) => (
            <ProbationTable
              periods={filter === 'open' ? periods.filter((period) => period.status === 'open') : periods}
              filter={filter}
            />
          )}
        </ResourceView>
      </div>
    </>
  )
}
