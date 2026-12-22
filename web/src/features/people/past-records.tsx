import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { useResource } from '../../api/use-resource.js'
import { formatCalendarDate, interpolate } from '../../i18n/format.js'
import { Button } from '../../ui/button.js'
import { loadOverview, type PastOverview } from '../past-reviews/api.js'
import { reviewState } from '../past-reviews/parts.js'
import { messages } from './messages.js'

const text = messages.person.past
const SHOWN = 10

export type PastRecord = { key: string; on: string | null; title: string; note: string | null; to: string }

export function pastRecordsOf(personId: string, { reviews, feedbacks }: PastOverview): PastRecord[] {
  return [
    ...reviews
      .filter((review) => review.person.id === personId)
      .map((review) => ({
        key: `review:${review.id}`,
        on: review.cycle.endsOn ?? review.cycle.startsOn,
        title: interpolate(text.review, { cycle: review.cycle.name }),
        note: review.released ? null : reviewState(review),
        to: `/reviews/history/reviews/${review.id}`,
      })),
    ...feedbacks
      .filter((feedback) => feedback.receiver.id === personId)
      .map((feedback) => ({
        key: `feedback:${feedback.id}`,
        on: feedback.givenOn,
        title: feedback.giver ? interpolate(text.feedbackOf, { name: feedback.giver.name }) : text.feedback,
        note: null,
        to: `/reviews/history/feedbacks/${feedback.id}`,
      })),
  ].sort((a, b) => (b.on ?? '').localeCompare(a.on ?? ''))
}

export const PastRecordsList = ({ records }: { records: PastRecord[] }) => (
  <RecordsSection id="pp-past" title={text.title} records={records} />
)

export function RecordsSection({ id, title, records }: { id: string; title: string; records: PastRecord[] }) {
  const [all, setAll] = useState(false)
  if (records.length === 0) return null
  return (
    <section className="pp-section" aria-labelledby={id}>
      <h2 className="pp-h" id={id}>
        {title}
      </h2>
      <ol className="pp-timeline">
        {(all ? records : records.slice(0, SHOWN)).map((record) => (
          <li key={record.key}>
            <span className="pp-when e-num">
              {record.on ? formatCalendarDate(record.on, 'long') : text.noDate}
            </span>
            <p>
              <Link className="pp-link" to={record.to}>
                {record.title}
              </Link>
              {record.note ? <span className="pp-tier">{record.note}</span> : null}
            </p>
          </li>
        ))}
      </ol>
      {!all && records.length > SHOWN ? (
        <div>
          <Button size="sm" variant="quiet" onClick={() => setAll(true)}>
            {interpolate(text.all, { count: records.length })}
          </Button>
        </div>
      ) : null}
    </section>
  )
}

export function PastRecords({ personId }: { personId: string }) {
  const resource = useResource(loadOverview)
  const data = resource.status === 'ready' ? resource.data : null
  const records = useMemo(() => (data ? pastRecordsOf(personId, data) : []), [personId, data])
  if (resource.status === 'error') return <p className="pp-note">{text.error}</p>
  return <PastRecordsList key={personId} records={records} />
}
