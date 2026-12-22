import { CaretRight, ClockCounterClockwise } from '@phosphor-icons/react'
import { type ReactNode, useEffect } from 'react'
import { Link } from 'react-router'
import { ApiError } from '../../api/fetch-json.js'
import { type Resource, useResource } from '../../api/use-resource.js'
import { formatCalendarDate, interpolate } from '../../i18n/format.js'
import { pageTitle } from '../../shell/page-header.js'
import { ButtonLink } from '../../ui/button.js'
import { EmptyState, ErrorState } from '../../ui/empty-state.js'
import { Skeleton } from '../../ui/skeleton.js'
import { loadOverview, type PastOverview, type PastReview } from './api.js'
import { messages } from './messages.js'

export const pastReviewsPath = '/reviews/history'

export const isEmpty = (overview: PastOverview) =>
  overview.reviews.length === 0 && overview.feedbacks.length === 0 && !overview.surveys?.length

export function PastReviewsLink() {
  const resource = useResource(loadOverview)
  if (resource.status !== 'ready' || isEmpty(resource.data)) return null
  return (
    <ButtonLink to={pastReviewsPath}>
      <ClockCounterClockwise aria-hidden="true" />
      {messages.title}
    </ButtonLink>
  )
}

export function PastHeader({ current }: { current?: string }) {
  useEffect(() => {
    document.title = pageTitle(current ?? messages.title)
  }, [current])
  return (
    <header className="e-top">
      <nav aria-label={messages.breadcrumb} className="rc-crumb">
        {current === undefined ? (
          <span aria-current="page">{messages.title}</span>
        ) : (
          <>
            <Link className="rc-crumb-link" to={pastReviewsPath}>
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
  resource,
  title,
  children,
}: {
  resource: Resource<T>
  title: (data: T) => string
  children: (data: T) => ReactNode
}) {
  const missing =
    resource.status === 'error' && resource.error instanceof ApiError && resource.error.status === 404
  return (
    <>
      <PastHeader current={resource.status === 'ready' ? title(resource.data) : ''} />
      <div className="e-body">
        {resource.status === 'ready' ? (
          children(resource.data)
        ) : resource.status === 'loading' ? (
          <Skeleton shape="detail" label={messages.loading} />
        ) : missing ? (
          <EmptyState
            icon={ClockCounterClockwise}
            {...messages.missing}
            action={
              <ButtonLink to={pastReviewsPath} size="sm">
                {messages.back}
              </ButtonLink>
            }
          />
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
