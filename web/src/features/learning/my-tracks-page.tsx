import { ChatCircleText, Check, LockSimple, Path, Play, SealCheck, Trophy } from '@phosphor-icons/react'
import { type CSSProperties, useEffect } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useResource } from '../../api/use-resource.js'
import { interpolate, plural } from '../../i18n/format.js'
import { pageTitle } from '../../shell/page-header.js'
import { ButtonLink } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { HelpTip } from '../../ui/help-tip.js'
import { ResourceView } from '../../ui/resource-view.js'
import { agentMessages } from './agent-messages.js'
import { securityAgentRoute } from './agent-page.js'
import { loadMine, type MyLearning, type PathLesson, type TrackPath } from './api.js'
import { UnitIcon } from './icons.js'
import { messages } from './messages.js'
import { focusUnit, type PathStep, pathSteps, pickTrack, progressPercent } from './track-view.js'

export const myTracksRoute = '/me/tracks'

export const trackRoute = (trackId: string) => `${myTracksRoute}?track=${encodeURIComponent(trackId)}`

export const lessonRoute = (trackId: string, lessonId: string) =>
  `${myTracksRoute}/${encodeURIComponent(trackId)}/lessons/${encodeURIComponent(lessonId)}`

const shift = (offset: number) => ({ '--x': `${offset}px` }) as CSSProperties

function LessonNode({ track, lesson }: { track: TrackPath; lesson: PathLesson }) {
  const to = lessonRoute(track.id, lesson.id)
  if (lesson.state === 'now') {
    return (
      <Link
        to={to}
        className="lr-node-link"
        aria-label={interpolate(messages.mine.lessonNow, { title: lesson.title })}
      >
        <span className="lr-node lr-node-now">
          <Play weight="fill" aria-hidden="true" />
        </span>
        <span className="lr-node-label">{lesson.title}</span>
      </Link>
    )
  }
  if (lesson.state === 'done') {
    return (
      <Link
        to={to}
        className="lr-node lr-node-done"
        aria-label={interpolate(messages.mine.lessonDone, { title: lesson.title })}
      >
        <Check weight="bold" aria-hidden="true" />
      </Link>
    )
  }
  return (
    <span
      className="lr-node lr-node-locked"
      role="img"
      aria-label={interpolate(messages.mine.lessonLocked, { title: lesson.title })}
    >
      <LockSimple weight="fill" aria-hidden="true" />
    </span>
  )
}

function Step({ track, step }: { track: TrackPath; step: PathStep }) {
  if (step.kind === 'unit') {
    return (
      <li className="lr-step-unit">
        {interpolate(messages.mine.unit, { number: step.number, title: step.unit.title })}
      </li>
    )
  }
  if (step.kind === 'trophy') {
    return (
      <li className="lr-step" style={shift(step.offset)}>
        <span
          className={step.reached ? 'lr-node lr-node-trophy lr-node-reached' : 'lr-node lr-node-trophy'}
          role="img"
          aria-label={messages.mine.trophy}
        >
          <Trophy weight="fill" aria-hidden="true" />
        </span>
      </li>
    )
  }
  return (
    <li className="lr-step" style={shift(step.offset)}>
      <LessonNode track={track} lesson={step.lesson} />
    </li>
  )
}

function Band({ track }: { track: TrackPath }) {
  const focus = focusUnit(track)
  return (
    <div className="lr-band">
      <UnitIcon icon={focus?.unit.icon ?? null} className="lr-band-icon" />
      <div>
        <h1 className="lr-band-title">{track.title}</h1>
        <p className="lr-band-unit">
          {track.completed || !focus
            ? messages.mine.done
            : interpolate(messages.mine.unit, { number: focus.number, title: focus.unit.title })}
        </p>
      </div>
      {track.completed ? (
        <Link className="lr-band-link" to={`/me/tracks/${encodeURIComponent(track.id)}/certificate`}>
          <SealCheck weight="fill" aria-hidden="true" />
          {messages.certificate.open}
        </Link>
      ) : null}
    </div>
  )
}

export function MyTracksView({ mine, requestedId }: { mine: MyLearning; requestedId: string | null }) {
  const track = pickTrack(mine, requestedId)
  if (!track) {
    return <EmptyState icon={Path} title={messages.mine.empty.title} text={messages.mine.empty.text} />
  }
  return (
    <div className="lr-mine">
      <section
        className="lr-path-area"
        aria-label={interpolate(messages.mine.pathLabel, { title: track.title })}
      >
        <Band track={track} />
        <ol className="lr-path">
          {pathSteps(track).map((step) => (
            <Step
              key={
                step.kind === 'lesson'
                  ? step.lesson.id
                  : step.kind === 'unit'
                    ? `unit-${step.unit.id}`
                    : 'trophy'
              }
              track={track}
              step={step}
            />
          ))}
        </ol>
      </section>
      <aside className="lr-side">
        <div className="lr-box">
          <h2 className="lr-box-title">
            {messages.mine.streak}
            <HelpTip label={messages.mine.streakHelpLabel} text={messages.mine.streakHelp} />
          </h2>
          <p className="lr-big">{plural(mine.streakDays, messages.mine.days)}</p>
        </div>
        <div className="lr-box lr-agent-entry">
          <h2 className="lr-box-title">{agentMessages.entry.title}</h2>
          <p className="e-muted">{agentMessages.entry.text}</p>
          <ButtonLink to={securityAgentRoute} size="sm">
            <ChatCircleText aria-hidden="true" />
            {agentMessages.entry.action}
          </ButtonLink>
        </div>
        <div className="lr-box">
          <h2 className="lr-box-title">{messages.mine.yours}</h2>
          <ul className="lr-yours">
            {mine.tracks.map((item) => {
              const on = item.id === track.id
              return (
                <li key={item.id}>
                  <Link
                    to={trackRoute(item.id)}
                    className={on ? 'lr-yours-link lr-yours-on' : 'lr-yours-link'}
                    aria-current={on ? 'true' : undefined}
                  >
                    <span className="lr-yours-title">{item.title}</span>
                    <span
                      className="lr-bar lr-yours-bar"
                      role="img"
                      aria-label={interpolate(messages.mine.trackProgress, {
                        done: item.done,
                        total: item.total,
                      })}
                    >
                      <i style={{ width: `${progressPercent(item)}%` }} />
                    </span>
                  </Link>
                </li>
              )
            })}
          </ul>
        </div>
      </aside>
    </div>
  )
}

export function MyTracksPage() {
  const resource = useResource(loadMine)
  const [params] = useSearchParams()
  useEffect(() => {
    document.title = pageTitle(messages.mine.title)
  }, [])
  return (
    <div className="e-body lr-body lr-mine-body">
      <ResourceView
        resource={resource}
        loading={messages.loading}
        error={{ title: messages.mine.loadError, ...messages.failure }}
      >
        {(mine) => <MyTracksView mine={mine} requestedId={params.get('track')} />}
      </ResourceView>
    </div>
  )
}
