import { HourglassMedium } from '@phosphor-icons/react'
import { type ReactNode, useCallback, useState } from 'react'
import { Link } from 'react-router'
import { useResource } from '../../api/use-resource.js'
import { formatCalendarDate, interpolate, plural } from '../../i18n/format.js'
import { useSession } from '../../session/session-context.js'
import { PageHeader } from '../../shell/page-header.js'
import { Avatar } from '../../ui/avatar.js'
import { Button } from '../../ui/button.js'
import { ConfirmPopover } from '../../ui/confirm-popover.js'
import { EmptyState } from '../../ui/empty-state.js'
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
import { QuestionsLine } from './probation-questions.js'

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

function PersonText({ person }: { person: ProbationSummary['person'] }) {
  if (!person) return <span className="pb-row-title e-muted">{text.unknownPerson}</span>
  const meta = [person.positionTitle, person.teamName].filter(Boolean).join(' · ')
  return (
    <>
      <Link className="pb-row-title" to={`/people/${person.id}`}>
        {person.name}
      </Link>
      {meta ? <span className="pb-row-meta">{meta}</span> : null}
    </>
  )
}

function PersonAvatar({ person }: { person: ProbationSummary['person'] }) {
  return person ? <Avatar name={person.name} personId={person.id} size="sm" /> : <span />
}

function Fact({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <li className="pb-fact">
      {label ? <span className="pb-fact-label">{label}</span> : null}
      <span>{children}</span>
    </li>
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
  if (periods.length === 0) {
    return (
      <div className="pb-empty-area">
        <EmptyState icon={HourglassMedium} title={empty.title} text={empty.text} />
      </div>
    )
  }
  return (
    <ul className="pb-rows" aria-label={text.caption}>
      {sortPeriods(periods).map((period) => {
        const situation = situationOf(period)
        return (
          <li className="pb-row" key={period.id}>
            <PersonAvatar person={period.person} />
            <div className="pb-row-text">
              <PersonText person={period.person} />
              <ul className="pb-facts">
                <Fact>
                  <span className="e-num">
                    {period.status === 'open'
                      ? interpolate(text.dayOf, { day: period.day, last: period.lastDay })
                      : formatCalendarDate(period.endsOn)}
                  </span>
                </Fact>
                <Fact label={text.columns.next}>
                  <span className="e-num">
                    {period.current
                      ? interpolate(text.nextDecision, {
                          day: period.current.day,
                          date: formatCalendarDate(period.current.dueOn),
                        })
                      : text.noNext}
                  </span>
                </Fact>
                <Fact label={text.columns.leader}>{period.leader?.name ?? text.noLeader}</Fact>
              </ul>
            </div>
            <span className="pb-status">
              <StatusDot status={situation.status} />
              {situation.label}
            </span>
          </li>
        )
      })}
    </ul>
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
      trigger={
        <Button variant="tertiary" size="sm">
          {c.follow}
        </Button>
      }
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
        <span className="pb-section-count">{plural(candidates.length, c.count)}</span>
        <HelpTip label={c.title} text={c.help} />
      </h2>
      <ul className="pb-rows" aria-label={c.caption}>
        {candidates.map((candidate) => (
          <li className="pb-row" key={candidate.person.id}>
            <PersonAvatar person={candidate.person} />
            <div className="pb-row-text">
              <PersonText person={candidate.person} />
              <ul className="pb-facts">
                <Fact label={c.columns.started}>
                  <span className="e-num">{formatCalendarDate(candidate.startDate)}</span>
                </Fact>
                <Fact>
                  <span className="e-num">{interpolate(text.dayOf, { day: candidate.day, last: 90 })}</span>
                </Fact>
                <Fact label={c.columns.next}>
                  <span className="e-num">
                    {interpolate(c.next, {
                      day: candidate.nextCheckpoint.day,
                      date: formatCalendarDate(candidate.nextCheckpoint.dueOn),
                    })}
                  </span>
                </Fact>
                <Fact label={c.columns.leader}>{candidate.leader?.name ?? text.noLeader}</Fact>
              </ul>
            </div>
            <span className="pb-action">
              <FollowButton candidate={candidate} onStarted={onStarted} />
            </span>
          </li>
        ))}
      </ul>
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
  const attention =
    resource.status === 'ready'
      ? periods.filter(
          (period) => period.status === 'open' && (period.overdue || period.risk || period.waitingDecision),
        ).length
      : 0
  const followed = new Set(started.flatMap((period) => (period.person ? [period.person.id] : [])))
  const peopleTeam = session.roles.includes('people_team')
  return (
    <>
      <PageHeader title={text.title} />
      <div className="e-body pb-body">
        <header className="pb-head">
          <p className="pb-head-eyebrow">{text.eyebrow}</p>
          <h2 className="pb-head-title">{text.title}</h2>
          {openCount === undefined ? (
            <p className="pb-head-summary" aria-hidden="true">
              <span className="pb-head-summary-bone" />
            </p>
          ) : (
            <p className="pb-head-summary">
              <span>
                <b>{plural(openCount, text.summary.open)}</b>
                {openCount > 0 ? plural(attention, text.summary.attention) : '.'}
              </span>
              <HelpTip label={text.title} text={text.help} />
            </p>
          )}
        </header>
        {peopleTeam ? <QuestionsLine /> : null}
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
        <ResourceView
          resource={resource}
          loading={text.loading}
          shape="rows"
          avatar
          rows={3}
          error={text.failure}
        >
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
