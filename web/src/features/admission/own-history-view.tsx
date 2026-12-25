import type { Profile } from '../../../../src/profile/profile.js'
import { formatCalendarDate, interpolate } from '../../i18n/format.js'
import { ButtonLink } from '../../ui/button.js'
import { tenure } from '../people/format.js'
import { dayMonth } from './journeys-view.js'
import { messages } from './messages.js'
import { byYear, ownMilestones, type PendingTrack } from './own-history.js'

const text = messages.journey.history

export function OwnFacts({ profile, today }: { profile: Profile; today: string }) {
  const { person, leader } = profile
  const facts = [
    person.startDate && !person.arriving
      ? {
          value: tenure(person.startDate, today),
          label: interpolate(text.facts.since, { date: formatCalendarDate(person.startDate, 'long') }),
        }
      : null,
    person.positionTitle ? { value: person.positionTitle, label: text.facts.position } : null,
    person.teamName ? { value: person.teamName, label: text.facts.team } : null,
    leader ? { value: leader.name, label: text.facts.leader } : null,
  ].filter((fact) => fact !== null)
  if (facts.length === 0) return null
  return (
    <dl className="e-kpis jo-facts">
      {facts.map((fact) => (
        <div key={fact.label}>
          <dt>{fact.label}</dt>
          <dd>{fact.value}</dd>
        </div>
      ))}
    </dl>
  )
}

export function OwnHistory({ profile }: { profile: Profile }) {
  const years = byYear(ownMilestones(profile))
  if (years.length === 0) return null
  return (
    <section aria-labelledby="jo-history">
      <h3 className="mo-group-title jo-title" id="jo-history">
        {text.title}
      </h3>
      {years.map(({ year, milestones }) => (
        <section key={year} className="jo-year" aria-labelledby={`jo-year-${year}`}>
          <h4 id={`jo-year-${year}`}>{year}</h4>
          <ol>
            {milestones.map((milestone) => (
              <li key={milestone.id}>
                <time dateTime={milestone.date}>{dayMonth(milestone.date)}</time>
                <span>{milestone.text}</span>
              </li>
            ))}
          </ol>
        </section>
      ))}
    </section>
  )
}

export function OwnPending({ tracks }: { tracks: readonly PendingTrack[] }) {
  if (tracks.length === 0) return null
  return (
    <section className="mo-group" aria-labelledby="jo-pending">
      <h3 className="mo-group-title jo-title" id="jo-pending">
        {text.pending}
      </h3>
      <ul className="mo-list">
        {tracks.map((track) => (
          <li key={track.id} className="mo-row">
            <span className="mo-text">
              <span className="mo-title">{track.title}</span>
              <span className="mo-muted">{track.detail}</span>
            </span>
            <ButtonLink size="sm" to="/me/tracks">
              {text.resume}
              <span className="e-visually-hidden"> {track.title}</span>
            </ButtonLink>
          </li>
        ))}
      </ul>
    </section>
  )
}
