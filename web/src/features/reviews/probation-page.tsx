import { useCallback, useState } from 'react'
import { Link } from 'react-router'
import { useResource } from '../../api/use-resource.js'
import { formatCalendarDate, interpolate, plural } from '../../i18n/format.js'
import { useSession } from '../../session/session-context.js'
import { PageHeader } from '../../shell/page-header.js'
import { Avatar } from '../../ui/avatar.js'
import { Button } from '../../ui/button.js'
import { ConfirmPopover } from '../../ui/confirm-popover.js'
import { TableEmpty } from '../../ui/data-table.js'
import { FilterTabs } from '../../ui/filter-tabs.js'
import { HelpTip } from '../../ui/help-tip.js'
import { ResourceView } from '../../ui/resource-view.js'
import { StatusDot } from '../../ui/status-dot.js'
import {
  type ListFilter,
  loadProbationCandidates,
  loadProbationList,
  type ProbationCandidate,
  type ProbationSummary,
  probationSummarySchema,
  startProbation,
} from './probation-api.js'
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

function PersonCell({ person }: { person: ProbationSummary['person'] }) {
  if (!person) return <span className="e-muted">{text.unknownPerson}</span>
  const meta = [person.positionTitle, person.teamName].filter(Boolean).join(' · ')
  return (
    <Link className="pb-person" to={`/people/${person.id}`}>
      <Avatar name={person.name} personId={person.id} size="sm" />
      <span>
        <b>{person.name}</b>
        {meta ? <small>{meta}</small> : null}
      </span>
    </Link>
  )
}

export function ProbationTable({
  periods,
  filter,
}: {
  periods: readonly ProbationSummary[]
  filter: ListFilter
}) {
  const empty = text.empty[filter]
  return (
    <table className="e-tbl e-data pb-list">
      <caption className="e-visually-hidden">{text.caption}</caption>
      <thead>
        <tr>
          <th scope="col">{text.columns.who}</th>
          <th scope="col">{text.columns.day}</th>
          <th scope="col">{text.columns.next}</th>
          <th scope="col">{text.columns.leader}</th>
          <th scope="col">{text.columns.status}</th>
        </tr>
      </thead>
      <tbody>
        {periods.length === 0 ? (
          <tr className="e-data-empty">
            <td colSpan={5}>
              <TableEmpty title={empty.title} text={empty.text} />
            </td>
          </tr>
        ) : null}
        {sortPeriods(periods).map((period) => {
          const situation = situationOf(period)
          return (
            <tr key={period.id}>
              <td data-label={text.columns.who}>
                <PersonCell person={period.person} />
              </td>
              <td className="e-num" data-label={text.columns.day}>
                {period.status === 'open'
                  ? interpolate(text.dayOf, { day: period.day, last: period.lastDay })
                  : formatCalendarDate(period.endsOn)}
              </td>
              <td className="e-num" data-label={text.columns.next}>
                {period.current
                  ? interpolate(text.nextDecision, {
                      day: period.current.day,
                      date: formatCalendarDate(period.current.dueOn),
                    })
                  : text.noNext}
              </td>
              <td data-label={text.columns.leader}>
                {period.leader?.name ?? <span className="e-muted">{text.noLeader}</span>}
              </td>
              <td data-label={text.columns.status}>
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

const c = text.candidates

function FollowButton({
  candidate,
  onStarted,
}: {
  candidate: ProbationCandidate
  onStarted: (period: ProbationSummary) => void
}) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const follow = async () => {
    setBusy(true)
    setError(null)
    try {
      const detail = await startProbation(candidate.person.id)
      setOpen(false)
      onStarted(probationSummarySchema.parse(detail))
    } catch {
      setError(c.failed)
    } finally {
      setBusy(false)
    }
  }
  return (
    <ConfirmPopover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) setError(null)
      }}
      trigger={<Button size="sm">{c.follow}</Button>}
      title={interpolate(c.confirm.title, { name: candidate.person.name })}
      text={interpolate(c.confirm.text, { date: formatCalendarDate(candidate.startDate) })}
      confirmLabel={c.confirm.confirm}
      cancelLabel={c.confirm.cancel}
      busy={busy}
      error={error}
      onConfirm={follow}
    />
  )
}

export function CandidatesTable({
  candidates,
  onStarted,
}: {
  candidates: readonly ProbationCandidate[]
  onStarted: (period: ProbationSummary) => void
}) {
  return (
    <section className="pb-candidates" aria-labelledby="pb-candidates-title">
      <h2 className="pb-section-h" id="pb-candidates-title">
        {c.title}
        <span className="e-muted pb-section-count">{plural(candidates.length, c.count)}</span>
        <HelpTip label={c.title} text={c.help} />
      </h2>
      <table className="e-tbl e-data pb-list">
        <caption className="e-visually-hidden">{c.caption}</caption>
        <thead>
          <tr>
            <th scope="col">{c.columns.who}</th>
            <th scope="col">{c.columns.started}</th>
            <th scope="col">{c.columns.day}</th>
            <th scope="col">{c.columns.next}</th>
            <th scope="col">{c.columns.leader}</th>
            <th scope="col">
              <span className="e-visually-hidden">{c.columns.action}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {candidates.map((candidate) => (
            <tr key={candidate.person.id}>
              <td data-label={c.columns.who}>
                <PersonCell person={candidate.person} />
              </td>
              <td className="e-num" data-label={c.columns.started}>
                {formatCalendarDate(candidate.startDate)}
              </td>
              <td className="e-num" data-label={c.columns.day}>
                {interpolate(text.dayOf, { day: candidate.day, last: 90 })}
              </td>
              <td className="e-num" data-label={c.columns.next}>
                {interpolate(c.next, {
                  day: candidate.nextCheckpoint.day,
                  date: formatCalendarDate(candidate.nextCheckpoint.dueOn),
                })}
              </td>
              <td data-label={c.columns.leader}>
                {candidate.leader?.name ?? <span className="e-muted">{text.noLeader}</span>}
              </td>
              <td className="pb-action">
                <FollowButton candidate={candidate} onStarted={onStarted} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}

function Candidates({
  followed,
  onStarted,
}: {
  followed: ReadonlySet<string>
  onStarted: (period: ProbationSummary) => void
}) {
  const session = useSession()
  const load = useCallback((signal: AbortSignal) => loadProbationCandidates(session)(signal), [session])
  const resource = useResource(load)
  if (resource.status !== 'ready') return null
  const shown = resource.data.filter((candidate) => !followed.has(candidate.person.id))
  if (shown.length === 0) return null
  return <CandidatesTable candidates={shown} onStarted={onStarted} />
}

export function ProbationPage() {
  const session = useSession()
  const [filter, setFilter] = useState<ListFilter>('open')
  const [started, setStarted] = useState<ProbationSummary[]>([])
  const load = useCallback((signal: AbortSignal) => loadProbationList('all', session)(signal), [session])
  const resource = useResource(load)
  const periods =
    resource.status === 'ready'
      ? [
          ...started.filter((period) => !resource.data.some((known) => known.id === period.id)),
          ...resource.data,
        ]
      : []
  const openCount =
    resource.status === 'ready' ? periods.filter((period) => period.status === 'open').length : undefined
  const meta = openCount === undefined ? undefined : plural(openCount, text.open)
  const followed = new Set(started.flatMap((period) => (period.person ? [period.person.id] : [])))
  const peopleTeam = session.roles.includes('people_team')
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
              count: resource.status === 'ready' ? periods.length : undefined,
            },
          ]}
          value={filter}
          onChange={setFilter}
          countsLoading={resource.status === 'loading'}
        />
        <ResourceView resource={resource} loading={text.loading} shape="table" rows={3} error={text.failure}>
          {() => (
            <ProbationTable
              periods={filter === 'open' ? periods.filter((period) => period.status === 'open') : periods}
              filter={filter}
            />
          )}
        </ResourceView>
        {peopleTeam ? (
          <Candidates
            followed={followed}
            onStarted={(period) => setStarted((current) => [period, ...current])}
          />
        ) : null}
      </div>
    </>
  )
}
