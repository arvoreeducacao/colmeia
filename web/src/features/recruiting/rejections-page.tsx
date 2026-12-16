import {
  CaretRight,
  Check,
  LockSimple,
  MagnifyingGlass,
  ProhibitInset,
  Warning,
  X,
} from '@phosphor-icons/react'
import { useCallback, useEffect, useId, useState } from 'react'
import { Link, useParams } from 'react-router'
import { ApiError } from '../../api/fetch-json.js'
import { interpolate } from '../../i18n/format.js'
import type { Session } from '../../session/session.js'
import { pageTitle } from '../../shell/page-header.js'
import { Avatar } from '../../ui/avatar.js'
import { ButtonLink } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { FilterTabs } from '../../ui/filter-tabs.js'
import { HelpTip } from '../../ui/help-tip.js'
import type { OpeningDetail, RejectionRow, RejectionsReview } from './api/schemas.js'
import { formatRelativeTime, formatScore } from './format.js'
import { messages } from './messages.js'
import { AgentMark, ExampleDataTag, LoadError, useRecruiting } from './recruiting-context.js'
import { useLoader } from './use-loader.js'

const text = messages.rejections

export type RejectionFilter = 'all' | 'agent' | 'person'

export function canReviewRejections(roles: Session['roles']): boolean {
  return roles.some((role) => role === 'people_team' || role === 'admin')
}

export function rejectionsPath(openingId: string): string {
  return `/openings/${openingId}/rejections`
}

export function stageName(stage: string | null, stages: readonly { id: string; name: string }[]): string {
  if (stage === null || stage === 'unknown') return text.unknownStage
  return stages.find((candidate) => candidate.id === stage)?.name ?? stage
}

export function filterRejections(rows: readonly RejectionRow[], filter: RejectionFilter): RejectionRow[] {
  if (filter === 'all') return [...rows]
  return rows.filter((row) => row.byAgent === (filter === 'agent'))
}

type OpeningRef = Pick<OpeningDetail, 'id' | 'title' | 'stages'>

function Who({ row }: { row: RejectionRow }) {
  if (row.byAgent) {
    return (
      <span className="rc-actor">
        <AgentMark />
        {text.byAgent}
      </span>
    )
  }
  const name = row.by?.name ?? text.someone
  return (
    <span className="rc-actor">
      {row.by ? <Avatar name={row.by.name} size="sm" /> : null}
      {name}
    </span>
  )
}

function Criteria({ criteria }: { criteria: RejectionRow['criteria'] }) {
  if (criteria.length === 0) return <p className="rc-box-note">{text.noCriteria}</p>
  return (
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
  )
}

function Rejection({ row, opening, now }: { row: RejectionRow; opening: OpeningRef; now: Date }) {
  const titleId = useId()
  return (
    <li>
      <article className={row.citesProtected ? 'rc-rj flagged' : 'rc-rj'} aria-labelledby={titleId}>
        <header className="rc-rj-head">
          <h3 id={titleId} className="rc-rj-name">
            <Link
              to={`/openings/${opening.id}/applications/${row.applicationId}`}
              aria-label={interpolate(text.openApplication, { name: row.candidate.name })}
            >
              {row.candidate.name}
            </Link>
          </h3>
          <span className="e-chip e-chip-line">{stageName(row.stage, opening.stages)}</span>
          <span className="rc-rj-score e-num">
            {row.score === null ? text.noScore : interpolate(text.score, { score: formatScore(row.score) })}
          </span>
          <Who row={row} />
          {row.rejectedAt ? (
            <time className="rc-rj-when" dateTime={row.rejectedAt}>
              {formatRelativeTime(row.rejectedAt, now)}
            </time>
          ) : null}
          {row.citesProtected ? (
            <span className="rc-rj-flag">
              <Warning aria-hidden="true" />
              {text.protected}
              <HelpTip label={text.protected} text={text.protectedHelp} />
            </span>
          ) : null}
        </header>
        <p className="rc-rj-reason">{row.reason ?? text.noReason}</p>
        <Criteria criteria={row.criteria} />
      </article>
    </li>
  )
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
    </header>
  )
}

export function RejectionsView({
  opening,
  review,
  now,
  initialFilter = 'all',
}: {
  opening: OpeningRef
  review: RejectionsReview
  now: Date
  initialFilter?: RejectionFilter
}) {
  const [filter, setFilter] = useState<RejectionFilter>(initialFilter)
  const rows = filterRejections(review.rejections, filter)
  const agentCount = review.rejections.filter((row) => row.byAgent).length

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
          <FilterTabs
            label={text.byWho}
            value={filter}
            onChange={setFilter}
            tabs={[
              { id: 'all', label: text.filters.all, count: review.rejections.length },
              { id: 'agent', label: text.filters.agent, count: agentCount },
              { id: 'person', label: text.filters.person, count: review.rejections.length - agentCount },
            ]}
          />
          {rows.length === 0 ? (
            <p className="e-muted">{text.emptyFilter}</p>
          ) : (
            <ul className="rc-rj-list">
              {rows.map((row) => (
                <Rejection key={row.applicationId} row={row} opening={opening} now={now} />
              ))}
            </ul>
          )}
        </div>
      )}
    </>
  )
}

const boneStages = ['first', 'second', 'third'] as const
const boneCards = ['first', 'second', 'third'] as const
const boneCriteria = ['first', 'second', 'third'] as const

export function RejectionsLoading() {
  return (
    <>
      <Header opening={null} loading />
      <div className="e-body rc-rj-page rc-rj-loading" role="status" aria-busy="true">
        <span className="e-visually-hidden">{messages.loading}</span>
        <i className="sk-bone rc-rj-sub-bone" aria-hidden="true" />
        <div className="rc-rj-stages" aria-hidden="true">
          {boneStages.map((stage) => (
            <div key={stage} className="rc-rj-stage">
              <i className="sk-bone rc-rj-stage-name-bone" />
              <i className="sk-bone rc-rj-stage-count-bone" />
            </div>
          ))}
        </div>
        <div aria-hidden="true">
          <FilterTabs
            label={text.byWho}
            value="all"
            onChange={() => {}}
            tabs={[
              { id: 'all', label: text.filters.all },
              { id: 'agent', label: text.filters.agent },
              { id: 'person', label: text.filters.person },
            ]}
          />
        </div>
        <div className="rc-rj-list" aria-hidden="true">
          {boneCards.map((card) => (
            <div key={card} className="rc-rj">
              <i className="sk-bone rc-rj-head-bone" />
              <i className="sk-bone rc-rj-reason-bone" />
              <div className="rc-rj-criteria">
                {boneCriteria.map((criterion) => (
                  <div key={criterion} className="rc-rj-criterion">
                    <i className="sk-bone rc-rj-criterion-name-bone" />
                    <i className="sk-bone rc-rj-criterion-note-bone" />
                  </div>
                ))}
              </div>
            </div>
          ))}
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
