import { CaretRight, ClockCounterClockwise } from '@phosphor-icons/react'
import { type ReactNode, useEffect, useMemo } from 'react'
import { Link, useParams } from 'react-router'
import { type Resource, useResource } from '../../api/use-resource.js'
import { isMissing, OutsideTeam } from '../../app/team-scope.js'
import { formatCalendarDate, interpolate } from '../../i18n/format.js'
import { messages as shellMessages } from '../../shell/messages.js'
import { pageTitle } from '../../shell/page-header.js'
import { ButtonLink } from '../../ui/button.js'
import { EmptyState, ErrorState } from '../../ui/empty-state.js'
import { Skeleton } from '../../ui/skeleton.js'
import { followsAllCycles } from '../reviews/performance-api.js'
import { loadOverview, type PastArea, type PastOverview, type PastReview } from './api.js'
import { messages } from './messages.js'

const slots = shellMessages.nav.slots

export const areas: Record<PastArea, { path: string; parent: { path: string; title: string } }> = {
  all: { path: '/reviews/history', parent: { path: '/reviews/cycles', title: slots.performance } },
  mine: { path: '/me/reviews/history', parent: { path: '/me/reviews', title: slots.my_reviews } },
  team: { path: '/me/team/reviews/history', parent: { path: '/me/team/reviews', title: slots.team_reviews } },
}

export const isEmpty = (overview: PastOverview) =>
  overview.reviews.length === 0 && overview.feedbacks.length === 0 && !overview.surveys?.length

export function useOverview(area: PastArea) {
  return useResource(useMemo(() => loadOverview(area), [area]))
}

export function PastReviewsLink({ area }: { area: PastArea }) {
  const resource = useOverview(area)
  if (resource.status !== 'ready' || isEmpty(resource.data)) return null
  return (
    <ButtonLink to={areas[area].path}>
      <ClockCounterClockwise aria-hidden="true" />
      {messages.title}
    </ButtonLink>
  )
}

export function PastHeader({ area, current }: { area: PastArea; current?: string }) {
  const { path, parent } = areas[area]
  useEffect(() => {
    document.title = pageTitle(current ?? messages.title)
  }, [current])
  return (
    <header className="e-top">
      <nav aria-label={messages.breadcrumb} className="rc-crumb">
        <Link className="rc-crumb-link" to={parent.path}>
          {parent.title}
        </Link>
        <CaretRight aria-hidden="true" />
        {current === undefined ? (
          <span aria-current="page">{messages.title}</span>
        ) : (
          <>
            <Link className="rc-crumb-link" to={path}>
              {messages.title}
            </Link>
            <CaretRight aria-hidden="true" />
            <span aria-current="page">{current}</span>
          </>
        )}
      </nav>
    </header>
  )
}

export function PastDetail<T>({
  area,
  resource,
  title,
  children,
}: {
  area: PastArea
  resource: Resource<T>
  title: (data: T) => string
  children: (data: T) => ReactNode
}) {
  const { id = '' } = useParams()
  return (
    <>
      <PastHeader area={area} current={resource.status === 'ready' ? title(resource.data) : ''} />
      <div className="e-body">
        {resource.status === 'ready' ? (
          children(resource.data)
        ) : resource.status === 'loading' ? (
          <Skeleton shape="detail" heading rows={2} label={messages.loading} />
        ) : isMissing(resource) ? (
          <OutsideTeam
            follows={(viewer) => area === 'team' && followsAllCycles(viewer)}
            to={`${areas.all.path}/reviews/${encodeURIComponent(id)}`}
          >
            <EmptyState
              icon={ClockCounterClockwise}
              {...messages.missing}
              action={
                <ButtonLink to={areas[area].path} size="sm">
                  {messages.back}
                </ButtonLink>
              }
            />
          </OutsideTeam>
        ) : (
          <ErrorState {...messages.error} onRetry={resource.retry} />
        )}
      </div>
    </>
  )
}

export const oneDecimal = (value: number) =>
  value.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })

export function reviewState(review: PastReview): string {
  if (review.person.left) return messages.state.left
  return review.released ? messages.state.released : messages.state.kept
}

export function formatRange(start: string | null, end: string | null): string {
  const [from, to] = [start, end].map((date) => (date ? formatCalendarDate(date, 'long') : null))
  if (from && to) {
    const year = ` de ${end?.slice(0, 4)}`
    const first = start?.slice(0, 4) === end?.slice(0, 4) ? from.replace(year, '') : from
    return interpolate(messages.range, { start: first, end: to })
  }
  return from ?? to ?? ''
}

export function withYears(text: string, dates: readonly (string | null)[]): string {
  const years = dates.flatMap((date) => (date ? [date.slice(0, 4)] : [])).sort()
  const [from, to] = [years[0], years.at(-1)]
  if (!from || !to) return interpolate(messages.only, { text })
  return interpolate(from === to ? messages.year : messages.years, { text, from, to })
}
