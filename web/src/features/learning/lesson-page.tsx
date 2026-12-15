import { CheckCircle, Fire, LockSimple, Trophy, X, XCircle } from '@phosphor-icons/react'
import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router'
import { ApiError } from '../../api/fetch-json.js'
import { useResource } from '../../api/use-resource.js'
import { interpolate, plural } from '../../i18n/format.js'
import { pageTitle } from '../../shell/page-header.js'
import { Avatar } from '../../ui/avatar.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { ResourceView } from '../../ui/resource-view.js'
import {
  checkAnswer,
  completeLesson,
  type Exercise,
  type LessonDone,
  type LessonView,
  loadLesson,
} from './api.js'
import {
  advance,
  answeredCount,
  currentExercise,
  isFinished,
  judge,
  type LessonFlow,
  optionLook,
  pick,
  startFlow,
} from './lesson-flow.js'
import { messages } from './messages.js'
import { lessonRoute, trackRoute } from './my-tracks-page.js'

function Message({ exercise, conversation }: { exercise: Exercise; conversation: boolean }) {
  if (!exercise.from && !exercise.body) return null
  if (conversation && exercise.from) {
    return (
      <div className="lr-msg">
        <Avatar name={exercise.from.name} />
        <p className="lr-bubble">
          <span className="e-visually-hidden">{exercise.from.name}: </span>
          {exercise.body}
        </p>
      </div>
    )
  }
  return (
    <div className="lr-card">
      {exercise.from ? <p className="lr-card-from">{exercise.from.name}</p> : null}
      {exercise.body ? <p className="lr-card-body">{exercise.body}</p> : null}
    </div>
  )
}

function Verdict({ flow, exercise }: { flow: LessonFlow; exercise: Exercise }) {
  const { verdict } = flow
  if (!verdict) return null
  const rightText = exercise.options
    .filter((option) => verdict.rightOptionIds.includes(option.id))
    .map((option) => option.text)
    .join(' / ')
  const Icon = verdict.correct ? CheckCircle : XCircle
  return (
    <div className={verdict.correct ? 'lr-verdict lr-verdict-right' : 'lr-verdict lr-verdict-wrong'}>
      <Icon weight="fill" className="lr-verdict-icon" aria-hidden="true" />
      <div>
        <p className="lr-verdict-title">{verdict.correct ? messages.lesson.right : messages.lesson.wrong}</p>
        {verdict.correct ? null : (
          <p className="lr-verdict-text">{interpolate(messages.lesson.rightAnswer, { text: rightText })}</p>
        )}
        {verdict.feedback ? <p className="lr-verdict-text">{verdict.feedback}</p> : null}
        {verdict.correct ? null : <p className="lr-verdict-text">{messages.lesson.comesBack}</p>}
      </div>
    </div>
  )
}

function Finished({ view, done }: { view: LessonView; done: LessonDone }) {
  return (
    <div className="lr-finished">
      <span className="lr-finished-mark">
        {done.trackCompleted ? (
          <Trophy weight="fill" aria-hidden="true" />
        ) : (
          <CheckCircle weight="fill" aria-hidden="true" />
        )}
      </span>
      <h1 className="lr-finished-title">{messages.lesson.done.title}</h1>
      {done.trackCompleted ? (
        <p className="lr-finished-text">
          {interpolate(messages.lesson.done.trackDone, { title: view.track.title })}
        </p>
      ) : null}
      <p className="lr-finished-streak">
        <Fire weight="fill" aria-hidden="true" />
        {interpolate(messages.lesson.done.streak, { days: plural(done.streakDays, messages.mine.days) })}
      </p>
      <div className="lr-finished-actions">
        {done.next ? (
          <ButtonLink variant="primary" size="lg" to={lessonRoute(done.next.trackId, done.next.lessonId)}>
            {messages.lesson.done.next}
          </ButtonLink>
        ) : null}
        <ButtonLink size="lg" to={trackRoute(view.track.id)}>
          {messages.lesson.done.back}
        </ButtonLink>
      </div>
    </div>
  )
}

type Saving =
  { status: 'idle' } | { status: 'saving' } | { status: 'failed' } | { status: 'done'; done: LessonDone }

export function LessonRunner({
  view,
  initial,
  initialSaving = { status: 'idle' },
}: {
  view: LessonView
  initial?: LessonFlow
  initialSaving?: Saving
}) {
  const [flow, setFlow] = useState(() => initial ?? startFlow(view.lesson.exercises.map((item) => item.id)))
  const [busy, setBusy] = useState(false)
  const [checkFailed, setCheckFailed] = useState(false)
  const [saving, setSaving] = useState<Saving>(initialSaving)
  const exerciseId = currentExercise(flow)
  const exercise = view.lesson.exercises.find((item) => item.id === exerciseId)

  const save = (answers: Record<string, string>) => {
    setSaving({ status: 'saving' })
    completeLesson(view.track.id, view.lesson.id, answers).then(
      (done) => setSaving({ status: 'done', done }),
      () => setSaving({ status: 'failed' }),
    )
  }

  const onCheck = () => {
    if (!exercise || flow.picked === null) return
    setBusy(true)
    setCheckFailed(false)
    checkAnswer(view.track.id, view.lesson.id, exercise.id, flow.picked)
      .then(
        (verdict) => setFlow((current) => judge(current, verdict)),
        () => setCheckFailed(true),
      )
      .finally(() => setBusy(false))
  }

  const onNext = () => {
    const next = advance(flow)
    setFlow(next)
    if (isFinished(next)) save(next.answers)
  }

  if (saving.status === 'done') return <Finished view={view} done={saving.done} />
  if (saving.status !== 'idle' || !exercise) {
    return (
      <div className="lr-finished">
        {saving.status === 'failed' ? (
          <>
            <p className="lr-finished-text" role="alert">
              {messages.lesson.saveError}
            </p>
            <Button variant="primary" onClick={() => save(flow.answers)}>
              {messages.lesson.retrySave}
            </Button>
          </>
        ) : (
          <p className="e-loading" role="status">
            {messages.lesson.saving}
          </p>
        )}
      </div>
    )
  }

  const answered = answeredCount(flow)
  const footLook = flow.verdict
    ? flow.verdict.correct
      ? 'lr-foot lr-foot-right'
      : 'lr-foot lr-foot-wrong'
    : 'lr-foot'
  return (
    <div className="lr-run">
      <div className="lr-top">
        <Link to={trackRoute(view.track.id)} className="lr-close" aria-label={messages.lesson.close}>
          <X aria-hidden="true" />
        </Link>
        <div
          className="lr-progress"
          role="progressbar"
          aria-label={messages.lesson.progressLabel}
          aria-valuemin={0}
          aria-valuemax={flow.total}
          aria-valuenow={answered}
        >
          <i style={{ width: `${flow.total === 0 ? 0 : (100 * answered) / flow.total}%` }} />
        </div>
        <span className="lr-count">
          {interpolate(messages.lesson.progress, { done: answered, total: flow.total })}
        </span>
      </div>
      <div className="lr-stage">
        <h1 className="lr-prompt">{exercise.prompt}</h1>
        <Message exercise={exercise} conversation={view.lesson.kind === 'conversation'} />
        <fieldset className="lr-options">
          <legend className="e-visually-hidden">{messages.lesson.optionsLabel}</legend>
          {exercise.options.map((option) => (
            <label key={option.id} className={`lr-option lr-option-${optionLook(flow, option.id)}`}>
              <input
                type="radio"
                className="lr-radio"
                name={`${view.lesson.id}-${exercise.id}`}
                value={option.id}
                checked={flow.picked === option.id}
                disabled={flow.verdict !== null}
                onChange={() => setFlow((current) => pick(current, option.id))}
              />
              {option.text}
            </label>
          ))}
        </fieldset>
      </div>
      <div className={footLook}>
        <div className="lr-foot-inner" aria-live="polite">
          <Verdict flow={flow} exercise={exercise} />
          {checkFailed ? (
            <p className="lr-verdict-text" role="alert">
              {messages.lesson.checkError}
            </p>
          ) : null}
        </div>
        {flow.verdict ? (
          <Button variant="primary" size="lg" className="lr-foot-button" onClick={onNext}>
            {messages.lesson.next}
          </Button>
        ) : (
          <Button
            variant="primary"
            size="lg"
            className="lr-foot-button"
            disabled={flow.picked === null || busy}
            onClick={onCheck}
          >
            {messages.lesson.check}
          </Button>
        )}
      </div>
    </div>
  )
}

function Locked({ trackId }: { trackId: string }) {
  return (
    <EmptyState
      icon={LockSimple}
      title={messages.lesson.locked.title}
      text={messages.lesson.locked.text}
      action={<ButtonLink to={trackRoute(trackId)}>{messages.lesson.locked.back}</ButtonLink>}
    />
  )
}

export function LessonPage() {
  const { trackId = '', lessonId = '' } = useParams()
  const load = useMemo(() => loadLesson(trackId, lessonId), [trackId, lessonId])
  const resource = useResource(load)
  useEffect(() => {
    if (resource.status === 'ready') document.title = pageTitle(resource.data.lesson.title)
  }, [resource])
  const locked =
    resource.status === 'error' && resource.error instanceof ApiError && resource.error.status === 409
  return (
    <div className="e-body lr-body lr-lesson-body">
      {locked ? (
        <Locked trackId={trackId} />
      ) : (
        <ResourceView
          resource={resource}
          loading={messages.loading}
          error={{ title: messages.lesson.loadError, ...messages.failure }}
        >
          {(view) => <LessonRunner key={`${view.track.id}/${view.lesson.id}`} view={view} />}
        </ResourceView>
      )}
    </div>
  )
}
