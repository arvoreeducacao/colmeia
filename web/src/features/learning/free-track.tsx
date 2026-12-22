import { Check } from '@phosphor-icons/react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { formatCalendarDate, interpolate } from '../../i18n/format.js'
import { ModelHead } from '../../ui/model-head.js'
import type { PathLesson, TrackPath } from './api.js'
import { buildMessages } from './build-messages.js'
import { ContentList } from './content-list.js'
import { withDue } from './track-view.js'
import '../recruiting/my-openings.css'

const t = buildMessages.mine

const stateText = (lesson: PathLesson): string =>
  lesson.state === 'locked'
    ? interpolate(t.opensOn, { date: lesson.opensOn ? formatCalendarDate(lesson.opensOn, 'long') : '' })
    : t.states[lesson.state]

export function freeSummary(track: TrackPath): string {
  if (track.completed) return t.completed
  const optional = track.units.some((unit) => unit.lessons.some((lesson) => !lesson.required))
  const someRequired = track.units.some((unit) => unit.lessons.some((lesson) => lesson.required))
  return interpolate(optional && someRequired ? t.progressRequired : t.progress, {
    done: track.done,
    total: track.total,
  })
}

export function FreeTrack({
  track,
  eyebrow,
  actions,
  note,
  hrefOf,
}: {
  track: TrackPath
  eyebrow?: string
  actions?: ReactNode
  note?: string
  hrefOf: (lesson: PathLesson) => string
}) {
  return (
    <>
      <ModelHead
        eyebrow={eyebrow}
        title={track.title}
        summary={withDue(freeSummary(track), track.completed ? null : track.dueOn)}
        actions={actions}
      />
      {note ? <p className="lr-time-note">{note}</p> : null}
      <div className="lr-types">
        <ContentList
          type={track.type}
          items={track.units.flatMap((unit) => unit.lessons)}
          title={(lesson) => {
            if (lesson.state === 'locked') return lesson.title
            return (
              <Link className="mo-title-link" to={hrefOf(lesson)}>
                {lesson.title}
              </Link>
            )
          }}
          aside={(lesson) => (
            <span className={`lr-content-state is-${lesson.state}`}>
              {lesson.state === 'done' ? <Check aria-hidden="true" /> : null}
              {stateText(lesson)}
            </span>
          )}
        />
      </div>
    </>
  )
}
