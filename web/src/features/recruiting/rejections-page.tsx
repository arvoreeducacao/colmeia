import {
  CaretRight,
  Check,
  LockSimple,
  MagnifyingGlass,
  ProhibitInset,
  Warning,
  X,
} from '@phosphor-icons/react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router'
import { ApiError } from '../../api/fetch-json.js'
import { interpolate, plural } from '../../i18n/format.js'
import type { Session } from '../../session/session.js'
import { pageTitle } from '../../shell/page-header.js'
import { Avatar } from '../../ui/avatar.js'
import { ButtonLink } from '../../ui/button.js'
import { byNumber, byText, DataTable, dataColumns } from '../../ui/data-table.js'
import { EmptyState } from '../../ui/empty-state.js'
import { HelpTip } from '../../ui/help-tip.js'
import { ListEmpty } from '../../ui/list-empty.js'
import { matches } from '../../ui/listbox.js'
import { SearchField } from '../../ui/search-field.js'
import { Select } from '../../ui/select.js'
import { Skeleton } from '../../ui/skeleton.js'
import type { OpeningDetail, RejectionRow, RejectionsReview } from './api/schemas.js'
import { formatRelativeTime, formatScore } from './format.js'
import { messages } from './messages.js'
import { AgentMark, ExampleDataTag, LoadError, useRecruiting } from './recruiting-context.js'
import { useLoader } from './use-loader.js'

const text = messages.rejections

export type RejectionWho = 'all' | 'agent' | 'person'

export type RejectionFilter = { query: string; stage: string | null; who: RejectionWho }

export const noRejectionFilter: RejectionFilter = { query: '', stage: null, who: 'all' }

const unknownStage = 'unknown'

export function canReviewRejections(roles: Session['roles']): boolean {
  return roles.some((role) => role === 'people_team' || role === 'admin')
}

export function rejectionsPath(openingId: string): string {
  return `/openings/${openingId}/rejections`
}

export function feedbackReviewPath(openingId: string): string {
  return `${rejectionsPath(openingId)}/review`
}

export function stageName(stage: string | null, stages: readonly { id: string; name: string }[]): string {
  if (stage === null || stage === unknownStage) return text.unknownStage
  return stages.find((candidate) => candidate.id === stage)?.name ?? stage
}

export function stageKey(row: Pick<RejectionRow, 'stage'>): string {
  return row.stage ?? unknownStage
}

export function stagesOfRejections(
  rows: readonly RejectionRow[],
  stages: readonly { id: string; name: string }[],
): { value: string; label: string }[] {
  const keys = new Set(rows.map(stageKey))
  const order = (key: string) => {
    const index = stages.findIndex((stage) => stage.id === key)
    return index === -1 ? stages.length + (key === unknownStage ? 1 : 0) : index
  }
  return [...keys]
    .sort((a, b) => order(a) - order(b))
    .map((key) => ({ value: key, label: stageName(key, stages) }))
}

export function filterRejections(rows: readonly RejectionRow[], filter: RejectionFilter): RejectionRow[] {
  return rows.filter(
    (row) =>
      (filter.who === 'all' || row.byAgent === (filter.who === 'agent')) &&
      (filter.stage === null || stageKey(row) === filter.stage) &&
      matches(row.candidate.name, filter.query),
  )
}

type OpeningRef = Pick<OpeningDetail, 'id' | 'title' | 'stages'>

function whoName(row: RejectionRow): string {
  if (row.byAgent) return text.byAgent
  return row.by?.name ?? text.someone
}

function Who({ row }: { row: RejectionRow }) {
  return (
    <span className="rc-actor">
      {row.byAgent ? (
        <AgentMark />
      ) : row.by ? (
        <Avatar name={row.by.name} personId={row.by.id} size="sm" />
      ) : null}
      {whoName(row)}
    </span>
  )
}

export function criterionLabel(criterion: string): string {
  return criterion.trim().replace(/[\s.,;:]+$/, '')
}

function Criteria({ criteria }: { criteria: RejectionRow['criteria'] }) {
  if (criteria.length === 0) return <p className="rc-rj-none">{text.noCriteria}</p>
  const met = criteria.filter((criterion) => criterion.met).length
  const missed = criteria.filter((criterion) => !criterion.met).map((criterion) => criterion.criterion)
  const summary = interpolate(text.criteriaMet, { met, total: criteria.length })
  return (
    <>
      {missed.length > 0 ? (
        <div className="rc-rj-missed-box">
          <p className="rc-rj-missed">{plural(missed.length, text.criteriaMissed)}</p>
          <ul className="rc-rj-missed-list">
            {missed.map((name) => (
              <li key={name}>
                <X className="rc-rj-missed-icon" aria-hidden="true" />
                {criterionLabel(name)}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <details className="rc-rj-more">
        <summary>
          <CaretRight className="rc-rj-caret" aria-hidden="true" />
          {summary}
        </summary>
        <ul className="rc-rj-criteria" aria-label={text.criteria}>
          {criteria.map((criterion) => (
            <li
              key={criterion.criterion}
              className={criterion.met ? 'rc-rj-criterion' : 'rc-rj-criterion missed'}
            >
              <p className="rc-rj-criterion-name">
                {criterion.met ? (
                  <Check className="rc-check-icon" aria-hidden="true" />
                ) : (
                  <X className="rc-check-icon" aria-hidden="true" />
                )}
                <span className="e-visually-hidden">{criterion.met ? text.met : text.missed}: </span>
                {criterion.criterion}
              </p>
              <p className="rc-rj-criterion-note">{criterion.note}</p>
            </li>
          ))}
        </ul>
      </details>
    </>
  )
}

function rejectionColumns(opening: OpeningRef, now: Date) {
  const column = dataColumns<RejectionRow>()
  const c = text.columns
  return column.columns([
    column.accessor((row) => row.candidate.name, {
      id: 'candidate',
      header: c.candidate,
      sortFn: byText,
      meta: { label: c.candidate },
      cell: ({ row }) => (
        <div className="rc-rj-who">
          <Link
            className="rc-rj-name"
            to={`/openings/${opening.id}/applications/${row.original.applicationId}`}
            aria-label={interpolate(text.openApplication, { name: row.original.candidate.name })}
          >
            {row.original.candidate.name}
          </Link>
          {row.original.citesProtected ? (
            <span className="rc-rj-flag">
              <Warning aria-hidden="true" />
              {text.protected}
              <HelpTip label={text.protected} text={text.protectedHelp} />
            </span>
          ) : null}
        </div>
      ),
    }),
    column.accessor((row) => stageName(row.stage, opening.stages), {
      id: 'stage',
      header: c.stage,
      sortFn: byText,
      meta: { label: c.stage },
      cell: ({ getValue }) => <span className="e-chip e-chip-line">{getValue()}</span>,
    }),
    column.accessor((row) => row.score ?? -1, {
      id: 'score',
      header: c.score,
      sortFn: byNumber,
      meta: { label: c.score, numeric: true },
      cell: ({ row }) =>
        row.original.score === null ? (
          <span className="e-muted">{text.noScore}</span>
        ) : (
          formatScore(row.original.score)
        ),
    }),
    column.accessor(whoName, {
      id: 'who',
      header: c.who,
      sortFn: byText,
      meta: { label: c.who },
      cell: ({ row }) => <Who row={row.original} />,
    }),
    column.accessor((row) => row.rejectedAt ?? '', {
      id: 'when',
      header: c.when,
      sortFn: byText,
      meta: { label: c.when },
      cell: ({ row }) =>
        row.original.rejectedAt ? (
          <time className="rc-rj-when" dateTime={row.original.rejectedAt}>
            {formatRelativeTime(row.original.rejectedAt, now)}
          </time>
        ) : null,
    }),
    column.accessor((row) => row.reason ?? '', {
      id: 'reason',
      header: c.reason,
      sortFn: byText,
      meta: { label: c.reason },
      cell: ({ row }) => (
        <div className="rc-rj-why">
          <p className="rc-rj-reason">{row.original.reason ?? text.noReason}</p>
          <Criteria criteria={row.original.criteria} />
        </div>
      ),
    }),
  ])
}

function StageCounts({ review, opening }: { review: RejectionsReview; opening: OpeningRef }) {
  if (review.byStage.length === 0) return null
  return (
    <dl className="rc-rj-stages" aria-label={text.perStage}>
      {review.byStage.map((entry) => (
        <div key={entry.stage} className="rc-rj-stage">
          <dt>{stageName(entry.stage, opening.stages)}</dt>
          <dd className="e-num">
            {interpolate(text.stageCount, { agent: entry.byAgent, person: entry.byPerson })}
          </dd>
        </div>
      ))}
    </dl>
  )
}

function RejectionsToolbar({
  stages,
  filter,
  onFilter,
  count,
}: {
  stages: readonly { value: string; label: string }[]
  filter: RejectionFilter
  onFilter: (filter: RejectionFilter) => void
  count: number
}) {
  const f = text.filters
  const whoOptions: { value: RejectionWho; label: string }[] = [
    { value: 'all', label: f.allWho },
    { value: 'agent', label: f.agent },
    { value: 'person', label: f.person },
  ]
  const filtering = filter.query.trim() !== '' || filter.stage !== null || filter.who !== 'all'
  return (
    <fieldset className="e-toolbar rc-rj-toolbar">
      <legend className="e-visually-hidden">{f.label}</legend>
      <SearchField
        label={f.search}
        value={filter.query}
        onChange={(query) => onFilter({ ...filter, query })}
      />
      {stages.length > 1 ? (
        <Select
          label={f.stage}
          hideLabel
          size="sm"
          className="rc-rj-filter"
          value={filter.stage ?? ''}
          options={[{ value: '', label: f.allStages }, ...stages]}
          onChange={(stage) => onFilter({ ...filter, stage: stage === '' ? null : stage })}
        />
      ) : null}
      <Select
        label={f.who}
        hideLabel
        size="sm"
        className="rc-rj-filter"
        value={filter.who}
        options={whoOptions}
        onChange={(who) => onFilter({ ...filter, who })}
      />
      {filtering ? (
        <button type="button" className="e-toolbar-clear" onClick={() => onFilter(noRejectionFilter)}>
          <X aria-hidden="true" />
          {f.clear}
        </button>
      ) : null}
      <span className="e-toolbar-count e-num" role="status">
        {plural(count, f.count)}
      </span>
    </fieldset>
  )
}

function Header({
  opening,
  loading = false,
}: {
  opening: Pick<OpeningRef, 'id' | 'title'> | null
  loading?: boolean
}) {
  return (
    <header className="e-top">
      <nav aria-label={messages.opening.breadcrumb} className="rc-crumb">
        <Link className="rc-crumb-link" to="/openings">
          {messages.openings.title}
        </Link>
        <CaretRight aria-hidden="true" />
        {opening ? (
          <>
            <Link className="rc-crumb-link" to={`/openings/${opening.id}`}>
              {opening.title}
            </Link>
            <CaretRight aria-hidden="true" />
          </>
        ) : null}
        {loading ? (
          <>
            <i className="sk-bone rc-rj-crumb-bone" aria-hidden="true" />
            <CaretRight aria-hidden="true" />
          </>
        ) : null}
        <span aria-current="page">{text.title}</span>
      </nav>
      <ExampleDataTag />
      {opening ? (
        <div className="e-top-actions">
          <ButtonLink to={feedbackReviewPath(opening.id)}>{text.readFeedback}</ButtonLink>
        </div>
      ) : null}
    </header>
  )
}

export function RejectionsView({
  opening,
  review,
  now,
  initialFilter = noRejectionFilter,
}: {
  opening: OpeningRef
  review: RejectionsReview
  now: Date
  initialFilter?: RejectionFilter
}) {
  const [filter, setFilter] = useState(initialFilter)
  const columns = useMemo(() => rejectionColumns(opening, now), [opening, now])
  const stages = useMemo(
    () => stagesOfRejections(review.rejections, opening.stages),
    [review.rejections, opening.stages],
  )
  const rows = useMemo(() => filterRejections(review.rejections, filter), [review.rejections, filter])

  return (
    <>
      <Header opening={opening} />
      <h1 className="e-visually-hidden">
        {text.title}: {opening.title}
      </h1>
      {review.rejections.length === 0 ? (
        <div className="e-body">
          <EmptyState icon={ProhibitInset} title={text.empty.title} text={text.empty.text} />
        </div>
      ) : (
        <div className="e-body rc-rj-page">
          <p className="rc-setup-sub">{text.sub}</p>
          <StageCounts review={review} opening={opening} />
          <section className="rc-rj-list" aria-label={text.caption}>
            <RejectionsToolbar stages={stages} filter={filter} onFilter={setFilter} count={rows.length} />
            {rows.length === 0 ? (
              <ListEmpty title={text.emptyFilter} onClear={() => setFilter(noRejectionFilter)} />
            ) : (
              <DataTable
                className="rc-rj-tbl"
                columns={columns}
                rows={rows}
                rowId={(row) => row.applicationId}
                initialSorting={[{ id: 'when', desc: true }]}
                pageSize={50}
              />
            )}
          </section>
        </div>
      )}
    </>
  )
}

const boneStages = ['first', 'second', 'third'] as const

export function RejectionsLoading() {
  return (
    <>
      <Header opening={null} loading />
      <div className="e-body rc-rj-page rc-rj-loading">
        <i className="sk-bone rc-rj-sub-bone" aria-hidden="true" />
        <div className="rc-rj-stages" aria-hidden="true">
          {boneStages.map((stage) => (
            <div key={stage} className="rc-rj-stage">
              <i className="sk-bone rc-rj-stage-name-bone" />
              <i className="sk-bone rc-rj-stage-count-bone" />
            </div>
          ))}
        </div>
        <div className="rc-rj-list">
          <div className="e-toolbar" aria-hidden="true">
            <i className="sk-bone e-search-bone" />
            <i className="sk-bone rc-rj-filter-bone" />
            <i className="sk-bone rc-rj-filter-bone" />
          </div>
          <Skeleton shape="table" stats={3} filters columns={6} label={messages.loading} rows={3} />
        </div>
      </div>
    </>
  )
}

function Forbidden({ openingId }: { openingId: string }) {
  return (
    <div className="e-body">
      <EmptyState
        icon={LockSimple}
        title={text.forbidden.title}
        text={text.forbidden.text}
        action={<ButtonLink to={`/openings/${openingId}`}>{text.backToOpening}</ButtonLink>}
      />
    </div>
  )
}

function NotFound() {
  return (
    <div className="e-body">
      <EmptyState
        icon={MagnifyingGlass}
        title={messages.opening.notFound.title}
        text={messages.opening.notFound.text}
        action={<ButtonLink to="/openings">{messages.opening.backToOpenings}</ButtonLink>}
      />
    </div>
  )
}

export function RejectionsPage() {
  const { openingId = '' } = useParams()
  const { client } = useRecruiting()
  const load = useCallback(
    () => Promise.all([client.getOpening(openingId), client.getRejections(openingId)]),
    [client, openingId],
  )
  const { state, reload } = useLoader(load)
  const title = state.status === 'ready' ? `${text.title} · ${state.data[0].title}` : text.title

  useEffect(() => {
    document.title = pageTitle(title)
  }, [title])

  if (state.status === 'loading') {
    return <RejectionsLoading />
  }
  if (state.status === 'error') {
    const status = state.error instanceof ApiError ? state.error.status : null
    return (
      <>
        <Header opening={null} />
        {status === 403 ? (
          <Forbidden openingId={openingId} />
        ) : status === 404 ? (
          <NotFound />
        ) : (
          <LoadError onRetry={reload} />
        )}
      </>
    )
  }
  const [opening, review] = state.data
  return <RejectionsView opening={opening} review={review} now={new Date()} />
}
