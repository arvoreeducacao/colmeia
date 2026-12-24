import { Target } from '@phosphor-icons/react'
import { useState } from 'react'
import { useResource } from '../../api/use-resource.js'
import { formatCalendarDate, interpolate } from '../../i18n/format.js'
import { messages as shellMessages } from '../../shell/messages.js'
import { PageHeader } from '../../shell/page-header.js'
import { EmptyState } from '../../ui/empty-state.js'
import { ModelHead } from '../../ui/model-head.js'
import { ResourceView } from '../../ui/resource-view.js'
import { PastReviewsLink } from '../past-reviews/parts.js'
import { loadMine, loadSelfReviews, type MyReview, type SelfReview } from './performance-api.js'
import { performanceMessages } from './performance-messages.js'
import { EvidenceList } from './performance-parts.js'
import { SelfReviewCard } from './performance-self.js'

const text = performanceMessages.mine
const reviewText = performanceMessages.review

export function MyReviewCard({ review }: { review: MyReview }) {
  return (
    <article className="pf-mine" aria-labelledby={`pf-mine-${review.id}`}>
      <header className="pf-mine-head">
        <h2 id={`pf-mine-${review.id}`}>{review.cycle.name}</h2>
        <span className="e-num e-muted">
          {interpolate(text.period, {
            start: formatCalendarDate(review.cycle.periodStart, 'long'),
            end: formatCalendarDate(review.cycle.periodEnd, 'long'),
          })}
        </span>
      </header>
      <ol className="pf-criteria">
        {review.criteria.map((criterion) => (
          <li key={criterion.key} className="pf-criterion">
            <div className="pf-criterion-head">
              <div>
                <h3 className="pf-criterion-name">{criterion.name}</h3>
                <span className="e-muted pf-criterion-meta">{performanceMessages.axis[criterion.axis]}</span>
              </div>
              <span className="pf-level-tag">
                {criterion.level ? performanceMessages.level[criterion.level] : reviewText.noLevel}
              </span>
            </div>
            {criterion.text ? <p className="pf-mine-text">{criterion.text}</p> : null}
            <EvidenceList items={criterion.evidence} />
          </li>
        ))}
      </ol>
      <div className="pf-closing">
        <div className="pf-read">
          <span className="pf-label">{reviewText.strongest}</span>
          <p>{review.strongest}</p>
        </div>
        <div className="pf-read">
          <span className="pf-label">{reviewText.toDevelop}</span>
          <p>{review.toDevelop}</p>
        </div>
      </div>
    </article>
  )
}

const loadEverything = async (signal: AbortSignal) => {
  const [self, closed] = await Promise.all([loadSelfReviews(signal), loadMine(signal)])
  return { self, closed }
}

function SelfReviews({ initial }: { initial: SelfReview[] }) {
  const [reviews, setReviews] = useState(initial)
  return reviews.map((review) => (
    <SelfReviewCard
      key={review.id}
      review={review}
      onChanged={(next) =>
        setReviews((current) => current.map((item) => (item.id === next.id ? next : item)))
      }
    />
  ))
}

export function MyReviewsPage() {
  const resource = useResource(loadEverything)
  return (
    <>
      <PageHeader title={text.title} actions={<PastReviewsLink area="mine" />} />
      <div className="e-body pf-mine-list">
        <ModelHead eyebrow={shellMessages.modes.me} title={text.title} summary={text.help} />
        <ResourceView
          resource={resource}
          loading={text.loading}
          shape="sections"
          rows={4}
          error={performanceMessages.failure}
        >
          {({ self, closed }) =>
            self.length === 0 && closed.length === 0 ? (
              <EmptyState icon={Target} title={text.empty.title} text={text.empty.text} />
            ) : (
              <>
                <SelfReviews initial={self} />
                {closed.map((review) => (
                  <MyReviewCard key={review.id} review={review} />
                ))}
              </>
            )
          }
        </ResourceView>
      </div>
    </>
  )
}
