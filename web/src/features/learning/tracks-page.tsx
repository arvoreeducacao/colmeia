import { Fish, Path, UsersThree } from '@phosphor-icons/react'
import { useState } from 'react'
import { Link } from 'react-router'
import { useResource } from '../../api/use-resource.js'
import { interpolate, plural } from '../../i18n/format.js'
import { PageHeader } from '../../shell/page-header.js'
import { ButtonLink } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { HelpTip } from '../../ui/help-tip.js'
import { ResourceView } from '../../ui/resource-view.js'
import { loadOverview, type TrackOverview } from './api.js'
import { KindIcon, UnitIcon } from './icons.js'
import { messages } from './messages.js'
import { phishingMessages } from './phishing-messages.js'
import { phishingRoute } from './phishing-page.js'
import { audienceLabel } from './track-view.js'
import { peopleRoute } from './training-page.js'

function ProgressBar({ value, className }: { value: number; className: string }) {
  return (
    <span className={className} role="img" aria-label={interpolate(messages.overview.progress, { value })}>
      <i style={{ width: `${value}%` }} />
    </span>
  )
}

function Completion({ track }: { track: TrackOverview }) {
  const { done } = track.stages
  return (
    <div className="lr-proof-strip">
      <p className="lr-proof-strip-text">
        <UsersThree aria-hidden="true" />
        {interpolate(messages.proof.summary, {
          done,
          total: track.people,
          verb: plural(done, messages.proof.concluded),
        })}
      </p>
      <Link className="lr-proof-link" to={peopleRoute(track.id)}>
        {messages.proof.open}
      </Link>
    </div>
  )
}

function Units({ track }: { track: TrackOverview }) {
  if (track.units.length === 0) return <p className="e-muted">{messages.overview.noUnits}</p>
  return track.units.map((unit, index) => (
    <article key={unit.id} className="lr-unit">
      <header className="lr-unit-head">
        <UnitIcon icon={unit.icon} className="lr-unit-icon" />
        <h2 className="lr-unit-title">
          {interpolate(messages.overview.unit, { number: index + 1, title: unit.title })}
        </h2>
        <span
          className="lr-unit-progress"
          title={interpolate(messages.overview.progress, { value: unit.progress })}
        >
          {unit.progress}%
        </span>
      </header>
      <ul className="lr-lessons">
        {unit.lessons.map((lesson) => (
          <li key={lesson.id} className="lr-lesson">
            <KindIcon kind={lesson.kind} className="lr-lesson-icon" />
            <span className="lr-lesson-title">{lesson.title}</span>
            <span className="lr-kind">{messages.kinds[lesson.kind]}</span>
            <span className="lr-cases">{plural(lesson.cases, messages.cases)}</span>
          </li>
        ))}
      </ul>
    </article>
  ))
}

export function TracksOverview({ tracks }: { tracks: TrackOverview[] }) {
  const [selectedId, setSelectedId] = useState(
    (tracks.find((track) => track.units.length > 0) ?? tracks[0])?.id,
  )
  const selected = tracks.find((track) => track.id === selectedId) ?? tracks[0]
  if (!selected) {
    return (
      <EmptyState icon={Path} title={messages.overview.empty.title} text={messages.overview.empty.text} />
    )
  }
  return (
    <div className="lr-board">
      <nav className="lr-list" aria-label={messages.overview.tracksLabel}>
        {tracks.map((track) => {
          const on = track.id === selected.id
          return (
            <button
              key={track.id}
              type="button"
              className={on ? 'lr-track lr-track-on' : 'lr-track'}
              aria-pressed={on}
              onClick={() => setSelectedId(track.id)}
            >
              <span className="lr-track-title">{track.title}</span>
              <span className="lr-track-meta">{audienceLabel(track)}</span>
              <ProgressBar value={track.progress} className="lr-bar" />
            </button>
          )
        })}
      </nav>
      <section className="lr-units" aria-label={selected.title}>
        <Completion track={selected} />
        <Units track={selected} />
      </section>
    </div>
  )
}

export function TracksPage() {
  const resource = useResource(loadOverview)
  const meta =
    resource.status === 'ready' ? (
      <>
        {plural(resource.data.length, messages.overview.count)}
        <HelpTip label={messages.overview.progressLabel} text={messages.overview.progressHelp} />
      </>
    ) : undefined
  return (
    <>
      <PageHeader
        title={messages.overview.title}
        meta={meta}
        actions={
          <ButtonLink to={phishingRoute}>
            <Fish aria-hidden="true" />
            {phishingMessages.open}
          </ButtonLink>
        }
      />
      <div className="e-body lr-body">
        <ResourceView
          resource={resource}
          loading={messages.loading}
          shape="cards"
          error={{ title: messages.overview.loadError, ...messages.failure }}
        >
          {(tracks) => <TracksOverview tracks={tracks} />}
        </ResourceView>
      </div>
    </>
  )
}
