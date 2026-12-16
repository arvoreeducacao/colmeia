import { Target } from '@phosphor-icons/react'
import { useResource } from '../../api/use-resource.js'
import { formatCalendarDate, interpolate } from '../../i18n/format.js'
import { PageHeader } from '../../shell/page-header.js'
import { EmptyState } from '../../ui/empty-state.js'
import { HelpTip } from '../../ui/help-tip.js'
import { ResourceView } from '../../ui/resource-view.js'
import { loadMine, type MyReview } from './performance-api.js'
import { performanceMessages } from './performance-messages.js'
import { EvidenceList } from './performance-parts.js'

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

export function MyReviewsPage() {
  const resource = useResource(loadMine)
  return (
    <>
      <PageHeader title={text.title} meta={<HelpTip label={text.title} text={text.help} side="below" />} />
      <div className="e-body pf-mine-list">
        <ResourceView
          resource={resource}
          loading={text.loading}
          shape="detail"
          error={performanceMessages.failure}
        >
          {(reviews) =>
            reviews.length === 0 ? (
              <EmptyState icon={Target} title={text.empty.title} text={text.empty.text} />
            ) : (
              reviews.map((review) => <MyReviewCard key={review.id} review={review} />)
            )
          }
        </ResourceView>
      </div>
    </>
  )
}
