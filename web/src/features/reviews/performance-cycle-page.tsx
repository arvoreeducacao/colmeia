import { CaretRight, Check, MagnifyingGlass, UsersThree, X } from '@phosphor-icons/react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, Navigate, useParams, useSearchParams } from 'react-router'
import { useResource } from '../../api/use-resource.js'
import { isMissing, OutsideTeam, useCompanySession, useViewScope } from '../../app/team-scope.js'
import { formatCalendarDate, interpolate, plural } from '../../i18n/format.js'
import { useSession } from '../../session/session-context.js'
import { pageTitle } from '../../shell/page-header.js'
import { AiMark } from '../../ui/ai.js'
import { useArrival } from '../../ui/ai-building.js'
import { Avatar } from '../../ui/avatar.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { matches } from '../../ui/listbox.js'
import { ResourceView } from '../../ui/resource-view.js'
import { SearchField } from '../../ui/search-field.js'
import { Select } from '../../ui/select.js'
import { type Status, StatusDot } from '../../ui/status-dot.js'
import { localToday } from '../people/format.js'
import { useReloadable } from '../time/use-reloadable.js'
import { CalibrationPanel, LateLine } from './performance-agent.js'
import {
  type CycleDetail,
  closeCycle,
  cyclesBase,
  followsAllCycles,
  loadCycle,
  loadReview,
  openCycle,
  PerformanceRequestError,
  type Review,
  type ReviewRow,
} from './performance-api.js'
import { performanceMessages } from './performance-messages.js'
import { ReviewPanel } from './performance-review.js'

const text = performanceMessages.cycle

const rowDot: Record<ReviewRow['status'], Status> = {
  excluded: 'idle',
  drafting: 'agent',
  to_sign: 'warn',
  signed: 'ok',
  closed: 'ok',
}

const order: Record<ReviewRow['status'], number> = {
  to_sign: 0,
  drafting: 1,
  signed: 2,
  closed: 3,
  excluded: 4,
}

export function sortRows(rows: readonly ReviewRow[]): ReviewRow[] {
  return [...rows].sort(
    (a, b) =>
      order[a.status] - order[b.status] ||
      (a.person?.name ?? '').localeCompare(b.person?.name ?? '', 'pt-BR'),
  )
}

export function defaultReview(rows: readonly ReviewRow[]): string | null {
  const inCycle = sortRows(rows).filter((row) => row.status !== 'excluded')
  return inCycle[0]?.id ?? null
}

export function stepState(cycle: CycleDetail, today: string) {
  const done = cycle.counts.inCycle > 0 && cycle.counts.drafting === 0
  const signed = cycle.counts.signed + cycle.counts.closed
  return [
    {
      key: 'drafts',
      label: text.steps.drafts,
      meta: plural(cycle.counts.drafting, text.steps.draftsMeta),
      state: cycle.status === 'closed' ? 'done' : cycle.status === 'draft' ? 'todo' : done ? 'done' : 'now',
    },
    {
      key: 'sign',
      label: text.steps.sign,
      meta: interpolate(text.steps.until, { date: formatCalendarDate(cycle.signBy) }),
      state:
        cycle.status !== 'open' || !done
          ? cycle.status === 'closed'
            ? 'done'
            : 'todo'
          : signed >= cycle.counts.inCycle
            ? 'done'
            : 'now',
    },
    {
      key: 'calibration',
      label: text.steps.calibration,
      meta: formatCalendarDate(cycle.calibrationOn),
      state:
        cycle.status === 'closed' || (cycle.counts.closed >= cycle.counts.inCycle && cycle.counts.inCycle > 0)
          ? 'done'
          : today >= cycle.calibrationOn && cycle.status === 'open'
            ? 'now'
            : 'todo',
    },
    {
      key: 'conversations',
      label: text.steps.conversations,
      meta: interpolate(text.steps.until, { date: formatCalendarDate(cycle.conversationsBy) }),
      state: cycle.status === 'closed' ? 'done' : 'todo',
    },
  ] as const
}

function Steps({ cycle, today }: { cycle: CycleDetail; today: string }) {
  const signed = cycle.counts.signed + cycle.counts.closed
  return (
    <div className="pf-steps">
      <ol>
        {stepState(cycle, today).map((step) => (
          <li key={step.key} className={`pf-step ${step.state}`}>
            <span className="pf-step-mark" aria-hidden="true">
              {step.state === 'done' ? <Check weight="bold" /> : null}
            </span>
            <span>
              <b>{step.label}</b>
              <small className="e-num">{step.meta}</small>
            </span>
          </li>
        ))}
      </ol>
      {cycle.status === 'draft' ? null : (
        <p className="pf-steps-count e-num">
          {interpolate(text.signed, { signed, total: cycle.counts.inCycle })}
        </p>
      )}
    </div>
  )
}

export type ReviewFilter = { query: string; status: Exclude<ReviewRow['status'], 'excluded'> | null }

export const noReviewFilter: ReviewFilter = { query: '', status: null }

const filterStatuses = ['to_sign', 'drafting', 'signed', 'closed'] as const

export function filterReviews(rows: readonly ReviewRow[], filter: ReviewFilter): ReviewRow[] {
  return sortRows(rows).filter(
    (row) =>
      (filter.status === null || row.status === filter.status) &&
      matches(row.person?.name ?? '', filter.query),
  )
}

function ReviewFilters({
  rows,
  filter,
  onFilter,
  count,
}: {
  rows: readonly ReviewRow[]
  filter: ReviewFilter
  onFilter: (filter: ReviewFilter) => void
  count: number
}) {
  const f = text.filters
  const present = filterStatuses.filter((status) => rows.some((row) => row.status === status))
  const filtering = filter.query.trim() !== '' || filter.status !== null
  return (
    <fieldset className="e-toolbar pf-filters">
      <legend className="e-visually-hidden">{f.label}</legend>
      <SearchField
        label={f.search}
        value={filter.query}
        onChange={(query) => onFilter({ ...filter, query })}
      />
      {present.length > 1 ? (
        <Select
          label={f.status}
          hideLabel
          size="sm"
          className="pf-status-filter"
          value={filter.status ?? ''}
          options={[
            { value: '', label: f.allStatuses },
            ...present.map((status) => ({ value: status, label: performanceMessages.reviewStatus[status] })),
          ]}
          onChange={(status) =>
            onFilter({ ...filter, status: present.find((item) => item === status) ?? null })
          }
        />
      ) : null}
      <span className="pf-filters-foot">
        <span className="e-toolbar-count e-num" role="status">
          {plural(count, f.count)}
        </span>
        {filtering ? (
          <button type="button" className="e-toolbar-clear" onClick={() => onFilter(noReviewFilter)}>
            <X aria-hidden="true" />
            {f.clear}
          </button>
        ) : null}
      </span>
    </fieldset>
  )
}

function ReviewList({
  rows,
  selected,
  onSelect,
  initialFilter = noReviewFilter,
}: {
  rows: readonly ReviewRow[]
  selected: string | null
  onSelect: (id: string) => void
  initialFilter?: ReviewFilter
}) {
  const [filter, setFilter] = useState(initialFilter)
  const shown = filterReviews(rows, filter)
  const inCycle = shown.filter((row) => row.status !== 'excluded')
  const out = filter.status === null ? shown.filter((row) => row.status === 'excluded') : []
  const item = (row: ReviewRow) => {
    const on = row.id === selected
    const label =
      row.status === 'excluded' && row.excludedReason
        ? performanceMessages.excludedReason[row.excludedReason]
        : performanceMessages.reviewStatus[row.status]
    return (
      <li key={row.id}>
        <button
          type="button"
          className={on ? 'pf-row on' : 'pf-row'}
          aria-current={on ? 'true' : undefined}
          disabled={row.status === 'excluded'}
          onClick={() => onSelect(row.id)}
        >
          <Avatar name={row.person?.name ?? '?'} personId={row.person?.id} size="sm" />
          <span className="pf-row-text">
            <b>{row.person?.name ?? '?'}</b>
            <small>{label}</small>
          </span>
          {row.status === 'excluded' ? null : row.status === 'drafting' ? (
            <span className="pf-row-ai" role="img" aria-label={label} title={label}>
              <AiMark state="working" />
            </span>
          ) : (
            <StatusDot status={rowDot[row.status]} label={label} />
          )}
        </button>
      </li>
    )
  }
  return (
    <nav className="pf-list" aria-label={text.inCycle}>
      <ReviewFilters rows={rows} filter={filter} onFilter={setFilter} count={inCycle.length + out.length} />
      {inCycle.length + out.length === 0 ? <p className="pf-none e-muted">{text.filters.none}</p> : null}
      {inCycle.length > 0 ? (
        <>
          <h2 className="pf-side-h">{text.inCycle}</h2>
          <ul>{inCycle.map(item)}</ul>
        </>
      ) : null}
      {out.length > 0 ? (
        <>
          <h2 className="pf-side-h">{text.outOfCycle}</h2>
          <ul>{out.map(item)}</ul>
        </>
      ) : null}
    </nav>
  )
}

export function ReviewSlot({
  review,
  id,
  today,
  onChanged,
}: {
  review: Review
  id: string
  today: string
  onChanged: (review: Review) => void
}) {
  const panel = (
    <ReviewPanel key={`${review.id}-${review.status}`} review={review} today={today} onChanged={onChanged} />
  )
  if (review.id === id) return panel
  return (
    <div className="pf-switching" inert aria-busy="true">
      {panel}
    </div>
  )
}

function SelectedReview({
  id,
  today,
  onChanged,
}: {
  id: string
  today: string
  onChanged: (review: Review) => void
}) {
  const session = useSession()
  const [drafting, setDrafting] = useState(false)
  const { resource, reload } = useReloadable(() => loadReview(id, session), drafting ? 10_000 : undefined)
  const shownId = useRef(id)
  useEffect(() => {
    if (shownId.current === id) return
    shownId.current = id
    reload()
  }, [id, reload])
  const [local, setLocal] = useState<Review | null>(null)
  const loadedStatus = resource.status === 'ready' ? resource.data.status : null
  useEffect(() => {
    setDrafting(loadedStatus === 'drafting')
  }, [loadedStatus])
  const arrived = useArrival(drafting)
  const shown =
    local && local.id === id && resource.status === 'ready'
      ? { status: 'ready' as const, data: local }
      : resource
  return (
    <ResourceView
      resource={shown}
      loading={performanceMessages.review.loading}
      shape="split"
      stats={4}
      error={performanceMessages.failure}
    >
      {(review) => (
        <div className={arrived ? 'e-ai-arrive' : undefined}>
          <ReviewSlot
            review={review}
            id={id}
            today={today}
            onChanged={(next) => {
              setLocal(next)
              onChanged(next)
            }}
          />
        </div>
      )}
    </ResourceView>
  )
}

function CycleActions({ cycle, onChanged }: { cycle: CycleDetail; onChanged: (cycle: CycleDetail) => void }) {
  const session = useSession()
  const [asking, setAsking] = useState<'open' | 'close' | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  if (!session.roles.includes('people_team') || cycle.status === 'closed') return null
  const run = async () => {
    setBusy(true)
    setError(null)
    try {
      onChanged(await (asking === 'open' ? openCycle(cycle.id) : closeCycle(cycle.id)))
      setAsking(null)
    } catch (caught) {
      setError(
        caught instanceof PerformanceRequestError && caught.code === 'invalid_state'
          ? text.failure.invalid_state
          : text.failure.generic,
      )
    } finally {
      setBusy(false)
    }
  }
  if (asking) {
    return (
      <div
        className="pf-confirm"
        role="alertdialog"
        aria-labelledby="pf-confirm-title"
        aria-describedby="pf-confirm-text"
      >
        <b id="pf-confirm-title">{asking === 'open' ? text.openConfirm : text.closeConfirm}</b>
        <p id="pf-confirm-text" className="pp-note">
          {asking === 'open' ? text.openText : text.closeText}
        </p>
        {error ? (
          <p className="e-field-error" role="alert">
            {error}
          </p>
        ) : null}
        <div className="pf-actions">
          <Button variant="primary" disabled={busy} onClick={run}>
            {busy ? text.working : text.confirm}
          </Button>
          <Button disabled={busy} onClick={() => setAsking(null)}>
            {text.back}
          </Button>
        </div>
      </div>
    )
  }
  return (
    <div className="pf-head-actions">
      {cycle.status === 'draft' ? (
        <>
          <ButtonLink to={`/reviews/cycles/${cycle.id}/edit`}>{text.edit}</ButtonLink>
          <Button variant="primary" onClick={() => setAsking('open')}>
            {text.openCycle}
          </Button>
        </>
      ) : (
        <Button onClick={() => setAsking('close')}>{text.closeCycle}</Button>
      )}
    </div>
  )
}

export function CycleView({
  cycle,
  today,
  onChanged,
}: {
  cycle: CycleDetail
  today: string
  onChanged: (cycle: CycleDetail) => void
}) {
  const session = useSession()
  const scope = useViewScope()
  const crumb = followsAllCycles(session) ? text.crumb : text.leaderCrumb
  const [params, setParams] = useSearchParams()
  const chosen = params.get('review')
  const selected = cycle.reviews.some((row) => row.id === chosen && row.status !== 'excluded')
    ? chosen
    : defaultReview(cycle.reviews)
  useEffect(() => {
    document.title = pageTitle(cycle.name)
  }, [cycle.name])
  const updateRow = (review: Review) =>
    onChanged({
      ...cycle,
      reviews: cycle.reviews.map((row) =>
        row.id === review.id
          ? {
              ...row,
              status: review.status,
              placement: review.placement.calibrated ?? review.placement.proposed,
              proposed: review.placement.proposed,
              calibrated: review.placement.calibrated,
              signedAt: review.signedAt,
              closedAt: review.closedAt,
            }
          : row,
      ),
    })
  return (
    <>
      <header className="e-top pf-top">
        <nav aria-label={crumb} className="pp-crumb">
          <Link className="pp-crumb-link" to={cyclesBase(scope)}>
            {crumb}
          </Link>
          <CaretRight aria-hidden="true" />
          <span aria-current="page">{cycle.name}</span>
        </nav>
        <CycleActions cycle={cycle} onChanged={onChanged} />
      </header>
      <div className="pf-page">
        <Steps cycle={cycle} today={today} />
        <LateLine cycle={cycle} />
        {cycle.status === 'open' && session.roles.includes('people_team') ? (
          <CalibrationPanel
            cycle={cycle}
            onSee={(id) => setParams({ review: id }, { replace: true })}
            onApplied={updateRow}
          />
        ) : null}
        {cycle.status === 'draft' ? (
          <EmptyState icon={UsersThree} title={text.draft.title} text={text.draft.text} />
        ) : cycle.reviews.length === 0 ? (
          <EmptyState icon={UsersThree} title={text.noReviews.title} text={text.noReviews.text} />
        ) : (
          <div className="pf-layout">
            <ReviewList
              rows={cycle.reviews}
              selected={selected}
              onSelect={(id) => setParams({ review: id }, { replace: true })}
            />
            <div className="pf-main">
              {selected ? (
                <SelectedReview id={selected} today={today} onChanged={updateRow} />
              ) : (
                <p className="pp-note">{text.pick}</p>
              )}
            </div>
          </div>
        )}
      </div>
    </>
  )
}

export const asksOutside = (rows: readonly Pick<ReviewRow, 'id'>[], asked: string | null) =>
  asked !== null && rows.every((row) => row.id !== asked)

export function CyclePage() {
  const { cycleId = '' } = useParams()
  const session = useSession()
  const scope = useViewScope()
  const load = useCallback(
    (signal: AbortSignal) => loadCycle(cycleId, session, scope)(signal),
    [cycleId, session, scope],
  )
  const resource = useResource(load)
  const [params] = useSearchParams()
  const company = useCompanySession()
  const [local, setLocal] = useState<CycleDetail | null>(null)
  const crumb = followsAllCycles(session) ? text.crumb : text.leaderCrumb
  const companyPath = `${cyclesBase('all')}/${encodeURIComponent(cycleId)}`
  if (resource.status === 'ready') {
    if (
      scope === 'team' &&
      followsAllCycles(company) &&
      asksOutside(resource.data.reviews, params.get('review'))
    )
      return <Navigate to={`${companyPath}?${params}`} replace />
    return <CycleView cycle={local ?? resource.data} today={localToday()} onChanged={setLocal} />
  }
  return (
    <>
      <header className="e-top">
        <nav aria-label={crumb} className="pp-crumb">
          <Link className="pp-crumb-link" to={cyclesBase(scope)}>
            {crumb}
          </Link>
        </nav>
      </header>
      <div className="e-body">
        {isMissing(resource) ? (
          <OutsideTeam follows={(viewer) => scope === 'team' && followsAllCycles(viewer)} to={companyPath}>
            <EmptyState
              icon={MagnifyingGlass}
              {...text.missing}
              action={<ButtonLink to={cyclesBase(scope)}>{text.backToCycles}</ButtonLink>}
            />
          </OutsideTeam>
        ) : (
          <ResourceView
            resource={resource}
            loading={text.loading}
            shape="split"
            stats={4}
            error={performanceMessages.failure}
          >
            {() => null}
          </ResourceView>
        )}
      </div>
    </>
  )
}
