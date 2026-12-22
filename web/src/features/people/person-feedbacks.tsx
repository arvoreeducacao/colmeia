import { useMemo } from 'react'
import { useResource } from '../../api/use-resource.js'
import { interpolate, plural } from '../../i18n/format.js'
import { loadReceivedBy, type ReceivedBy } from '../feedback/api.js'
import { dayKey } from '../feedback/view.js'
import { messages } from './messages.js'
import { type PastRecord, RecordsSection } from './past-records.js'

const text = messages.person.feedbacks

export const feedbackRecords = (items: ReceivedBy['items']): PastRecord[] =>
  items.map(({ id, at, giver, topic }) => ({
    key: id,
    on: dayKey(new Date(at)),
    title: topic
      ? interpolate(text.ofTopic, { name: giver.name, topic })
      : interpolate(text.of, { name: giver.name }),
    note: null,
    to: `/me/feedback/${id}`,
  }))

export function PersonFeedbacksView({ items, recent }: ReceivedBy) {
  if (items.length > 0)
    return <RecordsSection id="pp-feedbacks" title={text.title} records={feedbackRecords(items)} />
  if (!recent?.count) return null
  return (
    <section className="pp-section" aria-labelledby="pp-feedbacks">
      <h2 className="pp-h" id="pp-feedbacks">
        {text.title}
      </h2>
      <p className="pp-note">{interpolate(plural(recent.count, text.recent), { days: recent.days })}</p>
    </section>
  )
}

export function PersonFeedbacks({ personId }: { personId: string }) {
  const load = useMemo(() => loadReceivedBy(personId), [personId])
  const resource = useResource(load)
  if (resource.status === 'error') return <p className="pp-note">{text.error}</p>
  if (resource.status === 'loading') return null
  return <PersonFeedbacksView key={personId} {...resource.data} />
}
