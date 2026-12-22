import {
  ArrowLeft,
  BookOpen,
  CaretRight,
  Check,
  Clock,
  Diamond,
  Fire,
  FishSimple,
  Flag,
  Headset,
  Lightning,
  LockSimple,
  Path,
  Play,
  SealCheck,
  Trophy,
} from '@phosphor-icons/react'
import { type CSSProperties, useEffect, useId, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { type Resource, useResource } from '../../api/use-resource.js'
import { interpolate, plural } from '../../i18n/format.js'
import { PageHeader, pageTitle } from '../../shell/page-header.js'
import { ButtonLink } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { HelpTip } from '../../ui/help-tip.js'
import { ModelHead } from '../../ui/model-head.js'
import { ResourceView } from '../../ui/resource-view.js'
import { StatusDot } from '../../ui/status-dot.js'
import {
  loadMine,
  loadTeam,
  type MyLearning,
  type PathLesson,
  type PathUnit,
  type SecurityNumbers,
  type TeamTrack,
  type TrackPath,
} from './api.js'
import { assistantMessages } from './assistant-messages.js'
import { buildMessages } from './build-messages.js'
import { markEmailOpened } from './email-board-api.js'
import { FreeTrack, freeSummary } from './free-track.js'
import { UnitIcon } from './icons.js'
import { messages } from './messages.js'
import {
  focusUnit,
  groupByType,
  type PathStep,
  pathSteps,
  pickTrack,
  progressPercent,
  unitTips,
  withDue,
} from './track-view.js'
import { teamRoute } from './training-page.js'
import { myViewsRoute } from './visits-api.js'
import { visitsMessages } from './visits-messages.js'
import '../recruiting/my-openings.css'

export const myTracksRoute = '/me/tracks'

type RowState = 'completed' | 'going' | 'fresh'

const rowDots = { completed: 'ok', going: 'warn', fresh: 'idle' } as const

const rowState = (track: TrackPath): RowState =>
  track.completed ? 'completed' : track.done > 0 ? 'going' : 'fresh'

const longDay = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'long', timeZone: 'UTC' })

function stateText(track: TrackPath, state: RowState): string {
  if (state !== 'completed' || !track.completedOn) return messages.mine.states[state]
  return interpolate(messages.mine.states.completedOn, {
    date: longDay.format(new Date(`${track.completedOn}T00:00:00Z`)),
  })
}

export const trackRoute = (trackId: string) => `${myTracksRoute}?track=${encodeURIComponent(trackId)}`

export const lessonRoute = (trackId: string, lessonId: string) =>
  `${myTracksRoute}/${encodeURIComponent(trackId)}/lessons/${encodeURIComponent(lessonId)}`

export function MyTrackCrumb({ track, page }: { track: { id: string; title: string } | null; page: string }) {
  return (
    <header className="e-top">
      <nav aria-label={messages.mine.title} className="lr-crumb">
        <Link to={myTracksRoute}>{messages.mine.title}</Link>
        {track ? (
          <>
            <span className="lr-crumb-item">
              <CaretRight aria-hidden="true" />
              <Link to={trackRoute(track.id)}>{track.title}</Link>
            </span>
            <span className="lr-crumb-item">
              <CaretRight aria-hidden="true" />
              <span aria-current="page">{page}</span>
            </span>
          </>
        ) : null}
      </nav>
    </header>
  )
}

const shift = (offset: number) => ({ '--x': `${offset}px` }) as CSSProperties

const lockedIcons: Partial<Record<PathLesson['kind'], typeof LockSimple>> = {
  trophy: Trophy,
  challenge: Lightning,
}

function Tips({ unit }: { unit: PathUnit }) {
  return (
    <ul className="lr-tips">
      {unitTips(unit).map((item) => (
        <li key={item.id}>
          <b>{item.title}.</b> {item.tip}
        </li>
      ))}
    </ul>
  )
}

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
  const LockedIcon = lockedIcons[lesson.kind] ?? LockSimple
  return (
    <span
      className="lr-node lr-node-locked"
      role="img"
      aria-label={interpolate(messages.mine.lessonLocked, { title: lesson.title })}
    >
      <LockedIcon weight="fill" aria-hidden="true" />
    </span>
  )
}

function Step({ track, step }: { track: TrackPath; step: PathStep }) {
  if (step.kind === 'unit') {
    const title = interpolate(messages.mine.unit, { number: step.number, title: step.unit.title })
    if (!step.opened || unitTips(step.unit).length === 0) return <li className="lr-step-unit">{title}</li>
    return (
      <li className="lr-step-opened">
        <details>
          <summary className="lr-step-unit">
            <span className="lr-step-summary">
              {title}
              <span className="lr-step-tips">
                <BookOpen aria-hidden="true" />
                {messages.mine.tips.unit}
              </span>
            </span>
          </summary>
          <Tips unit={step.unit} />
        </details>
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
  const [open, setOpen] = useState(false)
  const tipsId = useId()
  const hasTips = !track.completed && focus !== undefined && unitTips(focus.unit).length > 0
  const doneInUnit = focus?.unit.lessons.filter((lesson) => lesson.state === 'done').length ?? 0
  return (
    <div className={open ? 'lr-band lr-band-open' : 'lr-band'}>
      <UnitIcon icon={focus?.unit.icon ?? null} className="lr-band-icon" />
      <div>
        <h1 className="lr-band-title">{track.title}</h1>
        <p className="lr-band-unit">
          {track.completed || !focus
            ? messages.mine.done
            : withDue(
                [
                  interpolate(messages.mine.unit, { number: focus.number, title: focus.unit.title }),
                  interpolate(messages.mine.unitDone, { done: doneInUnit, total: focus.unit.lessons.length }),
                ].join(' · '),
                track.dueOn,
              )}
        </p>
      </div>
      {track.completed ? (
        <Link className="lr-band-link" to={`/me/tracks/${encodeURIComponent(track.id)}/certificate`}>
          <SealCheck weight="fill" aria-hidden="true" />
          {messages.certificate.open}
        </Link>
      ) : null}
      {hasTips ? (
        <button
          type="button"
          className="lr-band-link lr-band-tips"
          aria-expanded={open}
          aria-controls={tipsId}
          onClick={() => setOpen((current) => !current)}
        >
          <BookOpen aria-hidden="true" />
          {messages.mine.tips.band}
        </button>
      ) : null}
      {hasTips && focus ? (
        <div id={tipsId} className="lr-band-body" hidden={!open}>
          <Tips unit={focus.unit} />
        </div>
      ) : null}
    </div>
  )
}

export function TeamBox({ team }: { team: readonly TeamTrack[] }) {
  if (team.length === 0) return null
  return (
    <div className="lr-box">
      <h2 className="lr-box-title">
        {messages.mine.team}
        <HelpTip label={messages.mine.teamHelpLabel} text={messages.mine.teamHelp} />
      </h2>
      <ul className="lr-yours">
        {team.map((item) => (
          <li key={item.id}>
            <Link
              to={teamRoute(item.id)}
              className="lr-yours-link lr-team-link"
              aria-label={interpolate(messages.mine.teamOpen, {
                title: item.title,
                done: item.done,
                total: item.total,
              })}
            >
              <span className="lr-yours-title">{item.title}</span>
              <span className="e-num e-muted">
                {interpolate(messages.mine.teamProgress, { done: item.done, total: item.total })}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}

function Resume({ mine }: { mine: MyLearning }) {
  const { current } = mine
  const track = mine.tracks.find((item) => item.id === current?.trackId)
  const lesson = track?.units.flatMap((unit) => unit.lessons).find((item) => item.id === current?.lessonId)
  if (!track || !lesson) return null
  return (
    <section className="lr-resume" aria-labelledby="lr-resume-title">
      <div className="mo-text">
        <p className="mo-muted">
          {track.order === 'free'
            ? `${track.title}, ${freeSummary(track)}`
            : interpolate(messages.mine.resume, { track: track.title, done: track.done, total: track.total })}
        </p>
        <h3 className="mo-hero-title" id="lr-resume-title">
          {lesson.title}
        </h3>
      </div>
      <ButtonLink variant="primary" to={lessonRoute(track.id, lesson.id)}>
        {track.done > 0 ? messages.mine.keep : messages.mine.start}
      </ButtonLink>
    </section>
  )
}

function MyTrackRow({ track }: { track: TrackPath }) {
  const state = rowState(track)
  const count = track.units.reduce((sum, unit) => sum + unit.lessons.length, 0)
  const lessons = plural(count, track.order === 'free' ? buildMessages.contents : messages.lessons)
  return (
    <li className="mo-row lr-my-row">
      <div className="mo-text">
        <h4 className="mo-title">
          <Link className="mo-title-link" to={trackRoute(track.id)}>
            {track.title}
          </Link>
        </h4>
        <p className="mo-muted">
          {withDue(
            track.required ? `${messages.requiredTrack} · ${lessons}` : lessons,
            track.completed ? null : track.dueOn,
          )}
        </p>
      </div>
      <span className="mo-fact is-strong">
        <StatusDot status={rowDots[state]} />
        {stateText(track, state)}
      </span>
      <span className="lr-my-action" aria-hidden="true">
        {messages.mine.actions[state]}
      </span>
    </li>
  )
}

export function MyTracksHome({ mine, team = [] }: { mine: MyLearning; team?: readonly TeamTrack[] }) {
  return (
    <>
      <ModelHead
        title={messages.mine.title}
        summary={mine.tracks.length > 0 ? plural(mine.waiting, messages.mine.waiting) : undefined}
      />
      <div className="lr-types">
        <Resume mine={mine} />
        {mine.tracks.length === 0 ? (
          <EmptyState icon={Path} title={messages.mine.empty.title} text={messages.mine.empty.text} />
        ) : null}
        {groupByType(mine.tracks, mine.types).map((group) => (
          <section key={group.type.id} className="mo-group" aria-labelledby={`lr-mine-${group.type.id}`}>
            <h3 className="mo-group-title lr-type-title" id={`lr-mine-${group.type.id}`}>
              {group.type.name}
            </h3>
            <ul className="mo-list">
              {group.tracks.map((track) => (
                <MyTrackRow key={track.id} track={track} />
              ))}
            </ul>
          </section>
        ))}
        {mine.tracks.length > 0 || team.length > 0 ? (
          <div className="lr-home-boxes">
            {mine.tracks.length > 0 ? <StreakBox days={mine.streakDays} /> : null}
            <TeamBox team={team} />
          </div>
        ) : null}
      </div>
    </>
  )
}

function StreakBox({ days }: { days: number }) {
  return (
    <div className="lr-box">
      <h2 className="lr-box-title">
        {messages.mine.streak}
        <HelpTip label={messages.mine.streakHelpLabel} text={messages.mine.streakHelp} />
      </h2>
      <p className="lr-big">{plural(days, messages.mine.days)}</p>
    </div>
  )
}

const baitDay = new Intl.DateTimeFormat('pt-BR', {
  day: 'numeric',
  month: 'short',
  timeZone: 'America/Sao_Paulo',
})

const reportPoints = 50

function NumbersBox({ days, numbers }: { days: number; numbers: SecurityNumbers }) {
  const words = messages.mine.numbers
  const rows = [
    { key: 'streak', Icon: Fire, value: days, forms: words.streak },
    { key: 'points', Icon: Diamond, value: numbers.points, forms: words.points },
    { key: 'reported', Icon: Flag, value: numbers.reported, forms: words.reported },
    { key: 'bitten', Icon: FishSimple, value: numbers.bitten, forms: words.bitten },
  ]
  return (
    <div className="lr-box">
      <h2 className="lr-box-title">
        {words.title}
        <HelpTip label={words.helpLabel} text={words.help} />
      </h2>
      <ul className="lr-numbers">
        {rows.map(({ key, Icon, value, forms }) => (
          <li key={key} className={`lr-number lr-number-${key}`}>
            <Icon weight="fill" aria-hidden="true" />
            <b>{value}</b>
            <span>{plural(value, forms)}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function SurpriseBox() {
  return (
    <div className="lr-box">
      <h2 className="lr-box-title">
        <Clock aria-hidden="true" />
        {messages.mine.surprise.title}
      </h2>
      <p className="lr-box-text">{messages.mine.surprise.text}</p>
    </div>
  )
}

function BaitsBox({ baits }: { baits: SecurityNumbers['baits'] }) {
  const words = messages.mine.baits
  return (
    <div className="lr-box">
      <h2 className="lr-box-title">{words.title}</h2>
      {baits.length === 0 ? (
        <p className="lr-box-text">{words.empty}</p>
      ) : (
        <ul className="lr-baits">
          {baits.map((bait) => (
            <li key={`${bait.at}-${bait.result}`}>
              <b>{bait.theme}</b>
              <span>
                {[
                  baitDay.format(new Date(bait.at)),
                  words[bait.result],
                  ...(bait.result === 'reported'
                    ? [interpolate(words.gained, { points: reportPoints })]
                    : []),
                ].join(' · ')}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export const assistantRoute = (trackId: string) => `${myTracksRoute}/${encodeURIComponent(trackId)}/assistant`

export function MyTracksBack() {
  return (
    <Link className="lr-proof-back lr-path-back" to={myTracksRoute}>
      <ArrowLeft aria-hidden="true" />
      {messages.mine.all}
    </Link>
  )
}

export function SecurityTabs({ trackId, on }: { trackId: string; on: 'path' | 'assistant' }) {
  const { tabs } = assistantMessages
  return (
    <nav className="lr-parts" aria-label={tabs.label}>
      <Link to={trackRoute(trackId)} aria-current={on === 'path' ? 'page' : undefined}>
        <Path aria-hidden="true" />
        {tabs.path}
      </Link>
      <Link to={assistantRoute(trackId)} aria-current={on === 'assistant' ? 'page' : undefined}>
        <Headset aria-hidden="true" />
        {tabs.assistant}
      </Link>
    </nav>
  )
}

export function SecuritySide({ days, numbers }: { days: number; numbers: SecurityNumbers }) {
  return (
    <>
      <NumbersBox days={days} numbers={numbers} />
      <SurpriseBox />
      <BaitsBox baits={numbers.baits} />
    </>
  )
}

export function MyTracksView({
  mine,
  requestedId,
  team = [],
}: {
  mine: MyLearning
  requestedId: string | null
  team?: readonly TeamTrack[]
}) {
  const track = pickTrack(mine, requestedId)
  const path = useRef<HTMLOListElement>(null)
  const openId = track?.id
  useEffect(() => {
    if (!openId) return
    const now = path.current?.querySelector('.lr-node-link')
    if (now && now.getBoundingClientRect().bottom > window.innerHeight)
      now.scrollIntoView({ block: 'center' })
  }, [openId])
  if (!track) {
    return (
      <>
        <EmptyState icon={Path} title={messages.mine.empty.title} text={messages.mine.empty.text} />
        <TeamBox team={team} />
      </>
    )
  }
  if (track.order === 'free') {
    return (
      <div className="lr-free">
        <Link className="lr-proof-back" to={myTracksRoute}>
          <ArrowLeft aria-hidden="true" />
          {messages.mine.all}
        </Link>
        <FreeTrack
          track={track}
          eyebrow={mine.types.find((type) => type.id === track.type)?.name}
          actions={
            <>
              <ButtonLink variant="tertiary" to={myViewsRoute(track.id)}>
                {visitsMessages.mine.open}
              </ButtonLink>
              {track.completed ? (
                <ButtonLink to={`/me/tracks/${encodeURIComponent(track.id)}/certificate`}>
                  {messages.certificate.open}
                </ButtonLink>
              ) : null}
            </>
          }
          note={visitsMessages.mine.notice}
          hrefOf={(lesson) =>
            lesson.linkedTrackId ? trackRoute(lesson.linkedTrackId) : lessonRoute(track.id, lesson.id)
          }
        />
      </div>
    )
  }
  const security = mine.security?.trackId === track.id ? mine.security : null
  return (
    <div className="lr-mine">
      <section
        className="lr-path-area"
        aria-label={interpolate(messages.mine.pathLabel, { title: track.title })}
      >
        <MyTracksBack />
        {security ? <SecurityTabs trackId={track.id} on="path" /> : null}
        <Band track={track} />
        <ol className="lr-path" ref={path}>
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
        {security && track.completed ? (
          <div className="lr-path-note">
            <SealCheck weight="fill" aria-hidden="true" />
            <div>
              <b>{messages.mine.finished.title}</b>
              <p>{messages.mine.finished.text}</p>
            </div>
          </div>
        ) : null}
      </section>
      <aside className="lr-side">
        <div className="lr-side-sticky">
          {security ? (
            <SecuritySide days={mine.streakDays} numbers={security} />
          ) : (
            <StreakBox days={mine.streakDays} />
          )}
          <div className="lr-box lr-time-box">
            <p>{visitsMessages.mine.notice}</p>
            <ButtonLink to={myViewsRoute(track.id)}>{visitsMessages.mine.open}</ButtonLink>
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
          <TeamBox team={team} />
        </div>
      </aside>
    </div>
  )
}

const pathBones = [
  { key: 'first', offset: 0 },
  { key: 'second', offset: -48 },
  { key: 'third', offset: 0 },
  { key: 'fourth', offset: 48 },
  { key: 'fifth', offset: 0 },
] as const

export function MyTracksLoading() {
  return (
    <div className="lr-mine" role="status" aria-live="polite" aria-busy="true">
      <span className="e-visually-hidden">{messages.loading}</span>
      <div className="lr-path-area" aria-hidden="true">
        <i className="sk-bone lr-band-bone" />
        <ol className="lr-path">
          {pathBones.map((bone) => (
            <li key={bone.key} className="lr-step" style={shift(bone.offset)}>
              <i className="sk-bone lr-node-bone" />
            </li>
          ))}
        </ol>
      </div>
      <aside className="lr-side" aria-hidden="true">
        <div className="lr-side-sticky">
          <div className="lr-box">
            <h2 className="lr-box-title">{messages.mine.streak}</h2>
            <i className="sk-bone lr-big-bone" />
          </div>
          <div className="lr-box">
            <h2 className="lr-box-title">{messages.mine.yours}</h2>
            <i className="sk-bone lr-line-bone" />
            <i className="sk-bone lr-line-bone" />
          </div>
        </div>
      </aside>
    </div>
  )
}

export function MyTracksPage() {
  const resource = useResource(loadMine)
  const team = useResource(loadTeam)
  const [params, setParams] = useSearchParams()
  const requestedId = params.get('track')
  const emailToken = params.get('email')
  useEffect(() => {
    if (!emailToken) return
    void markEmailOpened(emailToken).catch(() => {})
    setParams(
      (current) => {
        const next = new URLSearchParams(current)
        next.delete('email')
        return next
      },
      { replace: true },
    )
  }, [emailToken, setParams])
  const teamTracks = team.status === 'ready' ? team.data : []
  if (!requestedId) {
    return (
      <>
        <PageHeader title={messages.mine.title} />
        <div className="e-body">
          <ResourceView
            resource={resource}
            loading={messages.loading}
            shape="groups"
            error={{ title: messages.mine.loadError, ...messages.failure }}
          >
            {(mine) => <MyTracksHome mine={mine} team={teamTracks} />}
          </ResourceView>
        </div>
      </>
    )
  }
  return <MyTrackPath resource={resource} requestedId={requestedId} team={teamTracks} />
}

function MyTrackPath({
  resource,
  requestedId,
  team,
}: {
  resource: Resource<MyLearning>
  requestedId: string
  team: readonly TeamTrack[]
}) {
  useEffect(() => {
    document.title = pageTitle(messages.mine.title)
  }, [])
  return (
    <div className="e-body lr-body lr-mine-body">
      {resource.status === 'loading' ? (
        <MyTracksLoading />
      ) : (
        <ResourceView
          resource={resource}
          loading={messages.loading}
          shape="cards"
          error={{ title: messages.mine.loadError, ...messages.failure }}
        >
          {(mine) => <MyTracksView mine={mine} requestedId={requestedId} team={team} />}
        </ResourceView>
      )}
    </div>
  )
}
