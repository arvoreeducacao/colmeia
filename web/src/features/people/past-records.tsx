import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { formatCalendarDate, interpolate } from '../../i18n/format.js'
import type { Session } from '../../session/session.js'
import { useSession } from '../../session/session-context.js'
import { Button } from '../../ui/button.js'
import type { PastArea, PastOverview } from '../past-reviews/api.js'
import { areas, reviewState, useOverview } from '../past-reviews/parts.js'
import { messages } from './messages.js'

const text = messages.person.past
const SHOWN = 10

export type PastRecord = { key: string; on: string | null; title: string; note: string | null; to: string }

export type RecordAreas = { reviews: PastArea; feedbacks: PastArea }

export function recordAreas(personId: string, session: Session, mine: boolean): RecordAreas {
  if (mine) return { reviews: 'mine', feedbacks: 'mine' }
  if (session.roles.includes('people_team')) return { reviews: 'all', feedbacks: 'all' }
  return { reviews: personId === session.person.id ? 'mine' : 'team', feedbacks: 'mine' }
}

export function pastRecordsOf(
  personId: string,
  { reviews, feedbacks }: PastOverview,
  from: RecordAreas,
): PastRecord[] {
  return [
    ...reviews
      .filter((review) => review.person.id === personId)
      .map((review) => ({
        key: `review:${review.id}`,
        on: review.cycle.endsOn ?? review.cycle.startsOn,
        title: interpolate(text.review, { cycle: review.cycle.name }),
        note: review.released ? null : reviewState(review),
        to: `${areas[from.reviews].path}/reviews/${review.id}`,
      })),
    ...feedbacks
      .filter((feedback) => feedback.receiver.id === personId)
      .map((feedback) => ({
        key: `feedback:${feedback.id}`,
        on: feedback.givenOn,
        title: feedback.giver ? interpolate(text.feedbackOf, { name: feedback.giver.name }) : text.feedback,
        note: null,
        to: `${areas[from.feedbacks].path}/feedbacks/${feedback.id}`,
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

export function PastRecords({ personId, mine }: { personId: string; mine: boolean }) {
  const session = useSession()
  const resource = useOverview(mine ? 'mine' : 'all')
  const data = resource.status === 'ready' ? resource.data : null
  const records = useMemo(
    () => (data ? pastRecordsOf(personId, data, recordAreas(personId, session, mine)) : []),
    [personId, data, session, mine],
  )
  if (resource.status === 'error') return <p className="pp-note">{text.error}</p>
  return <PastRecordsList key={personId} records={records} />
}
