import type { Icon } from '@phosphor-icons/react'
import {
  ArrowSquareOut,
  CalendarCheck,
  CaretRight,
  ChatCircle,
  Exam,
  FunnelX,
  MagnifyingGlass,
  PhoneCall,
  SlidersHorizontal,
  Sparkle,
} from '@phosphor-icons/react'
import { type FormEvent, useCallback, useEffect, useId, useState } from 'react'
import { Link, useParams } from 'react-router'
import { ApiError } from '../../api/fetch-json.js'
import { interpolate, plural } from '../../i18n/format.js'
import { pageTitle } from '../../shell/page-header.js'
import { Avatar } from '../../ui/avatar.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import type { Activity, Decision, OpeningDetail, OpeningStage, StageActor } from './api/schemas.js'
import { daysSince, formatDueDate, formatNumber, formatPay, formatRelativeTime } from './format.js'
import { messages } from './messages.js'
import { AgentMark, ExampleDataTag, Loading, LoadError, useRecruiting } from './recruiting-context.js'
import { useLoader } from './use-loader.js'

const text = messages.opening

const activityIcons: Record<Activity['kind'], Icon> = {
  call: PhoneCall,
  schedule: CalendarCheck,
  filter: FunnelX,
  search: MagnifyingGlass,
  message: ChatCircle,
  grade: Exam,
  other: Sparkle,
}

export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? name
}

export function withoutDecision(detail: OpeningDetail, decisionId: string): OpeningDetail {
  return { ...detail, decisions: detail.decisions.filter((decision) => decision.id !== decisionId) }
}

export function withoutActivity(detail: OpeningDetail, activityId: string): OpeningDetail {
  return { ...detail, activity: detail.activity.filter((activity) => activity.id !== activityId) }
}

export function exitsLine(exits: OpeningDetail['exits']): string[] {
  const left =
    exits.withFeedback >= exits.total
      ? plural(exits.total, text.exits.allWithFeedback)
      : interpolate(text.exits.someWithFeedback, {
          total: formatNumber(exits.total),
          withFeedback: formatNumber(exits.withFeedback),
        })
  const right = plural(exits.feedbackWaiting, text.exits.waiting)
  return right ? [left, right] : [left]
}

function Actor({ actor }: { actor: StageActor }) {
  if (actor.type === 'agent') {
    return (
      <span className="rc-actor">
        <AgentMark />
        {messages.agentActions[actor.action]}
      </span>
    )
  }
  return (
    <span className="rc-actor">
      <Avatar name={actor.person.name} size="sm" />
      {firstName(actor.person.name)}
    </span>
  )
}

function Stage({ stage }: { stage: OpeningStage }) {
  return (
    <li className={stage.actor.type === 'person' ? 'rc-stage person' : 'rc-stage'}>
      <h3 className="rc-stage-name">{stage.name}</h3>
      <p className="rc-stage-count e-num">{formatNumber(stage.count)}</p>
      <Actor actor={stage.actor} />
      <p className="rc-stage-now">
        {stage.now.highlight ? <b className="rc-stage-highlight">{stage.now.highlight}</b> : null}
        {stage.now.highlight && stage.now.detail ? ' · ' : null}
        {stage.now.detail}
      </p>
      <p className="rc-stage-rule">
        <span className="e-visually-hidden">{text.passRulePrefix} </span>
        {stage.passRule}
      </p>
    </li>
  )
}

function DecisionCard({
  decision,
  busy,
  onDecide,
}: {
  decision: Decision
  busy: boolean
  onDecide: (decision: Decision, optionId: string) => void
}) {
  const titleId = useId()
  return (
    <article className="rc-decision" aria-labelledby={titleId}>
      <h3 id={titleId} className="rc-decision-title">
        {decision.title}
      </h3>
      {decision.people.length > 0 ? (
        <p className="rc-decision-people">
          {decision.people.map((person) => (
            <Avatar key={person.name} name={person.name} size="sm" />
          ))}
          {decision.detail}
        </p>
      ) : decision.detail ? (
        <p className="rc-decision-detail">{decision.detail}</p>
      ) : null}
      <div className="rc-decision-actions">
        {decision.options.map((option) => (
          <Button
            key={option.id}
            size="sm"
            variant={option.primary ? 'primary' : 'default'}
            disabled={busy}
            onClick={() => onDecide(decision, option.id)}
          >
            {option.label}
          </Button>
        ))}
      </div>
    </article>
  )
}

function ActivityItem({
  activity,
  now,
  busy,
  onUndo,
}: {
  activity: Activity
  now: Date
  busy: boolean
  onUndo: (activity: Activity) => void
}) {
  const IconComponent = activityIcons[activity.kind]
  return (
    <li className="rc-event">
      <IconComponent className="rc-event-icon" aria-hidden="true" />
      <p>
        {activity.summary}
        {activity.undoable ? (
          <button
            type="button"
            className="rc-undo"
            disabled={busy}
            aria-label={interpolate(text.undoLabel, { summary: activity.summary })}
            onClick={() => onUndo(activity)}
          >
            {text.undo}
          </button>
        ) : null}
      </p>
      <time className="rc-event-time" dateTime={activity.at}>
        {formatRelativeTime(activity.at, now)}
      </time>
    </li>
  )
}

function AskAgent({ onAsk }: { onAsk: (text: string) => Promise<void> }) {
  const inputId = useId()
  const [value, setValue] = useState('')
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle')
  const submit = (event: FormEvent) => {
    event.preventDefault()
    const request = value.trim()
    if (!request) return
    setState('sending')
    onAsk(request).then(
      () => {
        setValue('')
        setState('sent')
      },
      () => setState('failed'),
    )
  }
  return (
    <form className="rc-ask" onSubmit={submit}>
      <label htmlFor={inputId} className="e-visually-hidden">
        {text.ask}
      </label>
      <Sparkle className="rc-ask-icon" aria-hidden="true" />
      <input
        className="rc-ask-input"
        id={inputId}
        value={value}
        placeholder={text.askPlaceholder}
        maxLength={2000}
        onChange={(event) => {
          setValue(event.target.value)
          if (state !== 'sending') setState('idle')
        }}
      />
      <Button type="submit" size="sm" variant="quiet" disabled={state === 'sending' || !value.trim()}>
        {text.askSend}
      </Button>
      <p className="rc-ask-status" role="status">
        {state === 'sent' ? text.askSent : state === 'failed' ? text.actionFailed : ''}
      </p>
    </form>
  )
}

export function OpeningView({
  opening,
  now,
  busy = false,
  failed = false,
  onDecide,
  onUndo,
  onAsk,
}: {
  opening: OpeningDetail
  now: Date
  busy?: boolean
  failed?: boolean
  onDecide: (decision: Decision, optionId: string) => void
  onUndo: (activity: Activity) => void
  onAsk: (text: string) => Promise<void>
}) {
  const { goal } = opening
  const meta = [
    opening.manager.name,
    opening.team,
    opening.pay ? formatPay(opening.pay) : null,
    plural(daysSince(opening.openedAt, now), text.openedAgo),
  ].filter(Boolean)
  const emptySlots = Math.max(0, goal.target - goal.candidates.length)

  return (
    <>
      <header className="e-top">
        <nav aria-label={text.breadcrumb} className="rc-crumb">
          <Link className="rc-crumb-link" to="/openings">
            {messages.openings.title}
          </Link>
          <CaretRight aria-hidden="true" />
          <span aria-current="page">{opening.title}</span>
        </nav>
        <ExampleDataTag />
        <div className="e-top-actions">
          {opening.publicSlug ? (
            <a
              className="e-btn e-btn-quiet"
              href={`/careers/${opening.publicSlug}`}
              target="_blank"
              rel="noreferrer"
            >
              <ArrowSquareOut aria-hidden="true" />
              {text.publicPage}
            </a>
          ) : null}
          <ButtonLink to={`/openings/${opening.id}/setup`}>
            <SlidersHorizontal aria-hidden="true" />
            {text.howItRuns}
          </ButtonLink>
        </div>
      </header>
      <div className="rc-hero">
        <div>
          <h1 className="e-h1">{opening.title}</h1>
          <p className="rc-hero-meta">
            <Avatar name={opening.manager.name} size="sm" />
            <span className="rc-hero-meta-text">{meta.join(' · ')}</span>
          </p>
        </div>
        <section className="rc-target" aria-label={text.goalLabel}>
          <p>
            {goal.dueDate ? interpolate(text.goalDue, { date: formatDueDate(goal.dueDate) }) : text.goalNoDue}
            <b className="rc-target-progress">
              {interpolate(text.goalProgress, {
                reached: goal.reached,
                target: goal.target,
                owner: firstName(goal.owner.name),
              })}
            </b>
          </p>
          <ul className="rc-slots">
            {goal.candidates.map((candidate) => (
              <li key={candidate.applicationId}>
                <Link
                  to={`/openings/${opening.id}/applications/${candidate.applicationId}`}
                  title={candidate.name}
                  className="rc-slot-link"
                >
                  <Avatar name={candidate.name} />
                  <span className="e-visually-hidden">{candidate.name}</span>
                </Link>
              </li>
            ))}
            {Array.from({ length: emptySlots }, (_, index) => {
              const position = goal.candidates.length + index + 1
              return (
                <li key={`slot-${position}`} className="rc-slot-empty">
                  <span aria-hidden="true">{position}</span>
                  <span className="e-visually-hidden">{interpolate(text.emptySlot, { position })}</span>
                </li>
              )
            })}
          </ul>
        </section>
      </div>
      <div className="e-body rc-opening">
        <ol className="rc-stages" aria-label={text.stagesLabel}>
          {opening.stages.map((stage) => (
            <Stage key={stage.id} stage={stage} />
          ))}
        </ol>
        <p className="rc-exits">
          {exitsLine(opening.exits).map((part, index) => (
            <span key={part}>
              {index > 0 ? <span aria-hidden="true"> · </span> : null}
              {part}
            </span>
          ))}
        </p>
        {failed ? (
          <p className="rc-error" role="alert">
            {text.actionFailed}
          </p>
        ) : null}
        <div className="rc-cols">
          <section aria-labelledby="rc-with-you">
            <h2 id="rc-with-you" className="rc-h">
              {text.withYou} <span className="rc-h-count e-muted e-num">{opening.decisions.length}</span>
            </h2>
            {opening.decisions.length === 0 ? (
              <p className="e-muted">{text.withYouEmpty}</p>
            ) : (
              opening.decisions.map((decision) => (
                <DecisionCard key={decision.id} decision={decision} busy={busy} onDecide={onDecide} />
              ))
            )}
          </section>
          <section aria-labelledby="rc-agent-feed">
            <h2 id="rc-agent-feed" className="rc-h">
              <AgentMark />
              {text.agentFeed}
            </h2>
            {opening.activity.length === 0 ? (
              <p className="e-muted">{text.agentFeedEmpty}</p>
            ) : (
              <ul className="rc-feed">
                {opening.activity.map((activity) => (
                  <ActivityItem key={activity.id} activity={activity} now={now} busy={busy} onUndo={onUndo} />
                ))}
              </ul>
            )}
            <AskAgent onAsk={onAsk} />
          </section>
        </div>
      </div>
    </>
  )
}

function NotFoundOpening() {
  return (
    <div className="e-body">
      <EmptyState
        icon={MagnifyingGlass}
        title={text.notFound.title}
        text={text.notFound.text}
        action={<ButtonLink to="/openings">{text.backToOpenings}</ButtonLink>}
      />
    </div>
  )
}

export function OpeningPage() {
  const { openingId = '' } = useParams()
  const { client } = useRecruiting()
  const load = useCallback(() => client.getOpening(openingId), [client, openingId])
  const { state, reload, replace } = useLoader(load)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const title = state.status === 'ready' ? state.data.title : messages.openings.title

  useEffect(() => {
    document.title = pageTitle(title)
  }, [title])

  if (state.status === 'loading') return <Loading />
  if (state.status === 'error') {
    if (state.error instanceof ApiError && state.error.status === 404) return <NotFoundOpening />
    return <LoadError onRetry={reload} />
  }

  const opening = state.data
  const act = (action: () => Promise<void>, next: OpeningDetail) => {
    setBusy(true)
    setFailed(false)
    action().then(
      () => {
        replace(next)
        setBusy(false)
      },
      () => {
        setFailed(true)
        setBusy(false)
      },
    )
  }

  return (
    <OpeningView
      opening={opening}
      now={new Date()}
      busy={busy}
      failed={failed}
      onDecide={(decision, optionId) =>
        act(() => client.decide(decision.id, optionId), withoutDecision(opening, decision.id))
      }
      onUndo={(activity) =>
        act(() => client.undoActivity(activity.id), withoutActivity(opening, activity.id))
      }
      onAsk={(request) => client.askAgent(opening.id, request)}
    />
  )
}
