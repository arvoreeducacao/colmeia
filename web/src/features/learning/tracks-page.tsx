import { EnvelopeSimple, Fish, Path, PencilSimple, Plus, UsersThree } from '@phosphor-icons/react'
import { useCallback, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useResource } from '../../api/use-resource.js'
import { interpolate, plural } from '../../i18n/format.js'
import { PageHeader } from '../../shell/page-header.js'
import { ButtonLink } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { HelpTip } from '../../ui/help-tip.js'
import { ModelHead } from '../../ui/model-head.js'
import { ResourceView } from '../../ui/resource-view.js'
import { loadOverview, type OverviewStep, type TrackOverview } from './api.js'
import { emailMessages } from './email-messages.js'
import { type EmailBoard, loadEmailBoard } from './emails-api.js'
import { KindIcon, UnitIcon } from './icons.js'
import { messages } from './messages.js'
import { EmailsPanel, emailStepTitle, emailTiming } from './track-emails.js'
import { audienceLabel } from './track-view.js'
import { peopleRoute } from './training-page.js'

export const newTrackRoute = '/tracks/new'
export const editTrackRoute = (trackId: string) => `/tracks/${encodeURIComponent(trackId)}/edit`
export const tracksRoute = (trackId?: string) =>
  trackId ? `/tracks?track=${encodeURIComponent(trackId)}` : '/tracks'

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

function StepRow({
  step,
  track,
  board,
}: {
  step: OverviewStep
  track: TrackOverview
  board: EmailBoard | null
}) {
  if (step.kind === 'email') {
    const Icon = step.email.type === 'bait' ? Fish : EnvelopeSimple
    const detail = emailStepTitle(step, board?.scenarios)
    const title = step.title.trim()
    const blocked = step.email.type === 'plain' && board !== null && !board.sending.plainReady
    return (
      <li className="lr-lesson lr-step-email">
        <Icon aria-hidden="true" className="lr-lesson-icon" />
        <span className="lr-lesson-title">
          {title || detail}
          {title ? <small className="lr-step-detail">{detail}</small> : null}
        </span>
        <span className="lr-kind">{emailMessages.steps[step.email.type]}</span>
        <span className={blocked ? 'lr-cases lr-step-blocked' : 'lr-cases'}>
          {blocked
            ? emailMessages.steps.noSender
            : track.emails
              ? emailTiming(track, step.id, track.emails.plan)
              : null}
        </span>
      </li>
    )
  }
  return (
    <li className="lr-lesson">
      <KindIcon kind={step.kind} className="lr-lesson-icon" />
      <span className="lr-lesson-title">{step.title}</span>
      <span className="lr-kind">{messages.kinds[step.kind]}</span>
      <span className="lr-cases">
        {step.minutes === null ? plural(step.cases, messages.cases) : plural(step.minutes, messages.minutes)}
      </span>
    </li>
  )
}

const revealTrack = (node: HTMLButtonElement | null) => {
  node?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
}

function Units({ track, board }: { track: TrackOverview; board: EmailBoard | null }) {
  if (track.units.length === 0) return <p className="e-muted">{messages.overview.noUnits}</p>
  let number = 0
  return track.units.map((unit) => {
    const lessons = unit.steps.some((step) => step.kind !== 'email')
    if (lessons) number += 1
    return (
      <article key={unit.id} className="lr-unit">
        <header className="lr-unit-head">
          <UnitIcon icon={unit.icon} className="lr-unit-icon" />
          <h2 className="lr-unit-title">
            {lessons ? interpolate(messages.overview.unit, { number, title: unit.title }) : unit.title}
          </h2>
          {lessons ? (
            <span
              className="lr-unit-progress"
              title={interpolate(messages.overview.progress, { value: unit.progress })}
            >
              {unit.progress}%
            </span>
          ) : null}
        </header>
        <ul className="lr-lessons">
          {unit.steps.map((step) => (
            <StepRow key={step.id} step={step} track={track} board={board} />
          ))}
        </ul>
      </article>
    )
  })
}

export function TracksOverview({
  tracks,
  board = null,
  onChanged = () => {},
}: {
  tracks: TrackOverview[]
  board?: EmailBoard | null
  onChanged?: () => void
}) {
  const [params, setParams] = useSearchParams()
  const selectedId = params.get('track') ?? (tracks.find((track) => track.units.length > 0) ?? tracks[0])?.id
  const setSelectedId = (id: string) => setParams({ track: id }, { replace: true })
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
              ref={on ? revealTrack : undefined}
              className={on ? 'lr-track lr-track-on' : 'lr-track'}
              aria-pressed={on}
              onClick={() => setSelectedId(track.id)}
            >
              <span className="lr-track-title">{track.title}</span>
              <span className="lr-track-meta">
                {!track.hasLessons && track.emails
                  ? [
                      plural(track.emails.steps, emailMessages.editor.emails),
                      emailMessages.panel.status[track.emails.status].toLowerCase(),
                    ].join(' · ')
                  : audienceLabel(track)}
              </span>
              {track.hasLessons ? <ProgressBar value={track.progress} className="lr-bar" /> : null}
            </button>
          )
        })}
      </nav>
      <section className="lr-units" aria-label={selected.title}>
        <div className="lr-units-head">
          <h2 className="e-h2 lr-units-title">{selected.title}</h2>
          <ButtonLink size="sm" to={editTrackRoute(selected.id)}>
            <PencilSimple aria-hidden="true" />
            {emailMessages.editTrack}
          </ButtonLink>
        </div>
        {selected.hasLessons ? <Completion track={selected} /> : null}
        {selected.emails ? (
          <EmailsPanel
            key={selected.id}
            trackId={selected.id}
            emails={selected.emails}
            sending={board?.sending ?? null}
            afterLessons={selected.hasLessons}
            onChanged={onChanged}
          />
        ) : null}
        <Units track={selected} board={board} />
      </section>
    </div>
  )
}

export function TracksPage() {
  const [load, setLoad] = useState(() => loadOverview)
  const resource = useResource(load)
  const board = useResource(loadEmailBoard)
  const reload = useCallback(() => setLoad(() => (signal: AbortSignal) => loadOverview(signal)), [])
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
        actions={
          <ButtonLink to={newTrackRoute}>
            <Plus aria-hidden="true" />
            {emailMessages.newTrack}
          </ButtonLink>
        }
      />
      <div className="e-body lr-body">
        <ModelHead
          eyebrow={messages.overview.eyebrow}
          title={messages.overview.title}
          pending={resource.status === 'loading'}
          summary={meta}
        />
        <ResourceView
          resource={resource}
          loading={messages.loading}
          shape="split"
          error={{ title: messages.overview.loadError, ...messages.failure }}
        >
          {(tracks) => (
            <TracksOverview
              tracks={tracks}
              board={board.status === 'ready' ? board.data : null}
              onChanged={reload}
            />
          )}
        </ResourceView>
      </div>
    </>
  )
}
