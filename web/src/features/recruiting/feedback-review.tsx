import { CaretLeft, CaretRight, CheckCircle, LockSimple } from '@phosphor-icons/react'
import { type ReactNode, useCallback, useEffect, useId, useRef, useState } from 'react'
import { Link, useBlocker, useParams } from 'react-router'
import { ApiError } from '../../api/fetch-json.js'
import { interpolate, plural } from '../../i18n/format.js'
import { pageTitle } from '../../shell/page-header.js'
import { AlertDialog } from '../../ui/alert-dialog.js'
import { useAutoGrow } from '../../ui/auto-grow.js'
import { Avatar } from '../../ui/avatar.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { ConfirmPopover } from '../../ui/confirm-popover.js'
import { EmptyState } from '../../ui/empty-state.js'
import { StatusDot } from '../../ui/status-dot.js'
import type { WaitingFeedback, WaitingFeedbackItem } from './api/schemas.js'
import { formatClock, formatScore } from './format.js'
import { messages } from './messages.js'
import { firstName } from './opening-page.js'
import { ExampleDataTag, LoadError, useRecruiting } from './recruiting-context.js'
import { rejectionsPath } from './rejections-page.js'
import { useLoader } from './use-loader.js'

const text = messages.feedbackReview

export const undoForMs = 10_000

export function factsOf(item: Pick<WaitingFeedbackItem, 'stage' | 'score'>): string {
  return [
    item.stage,
    item.score === null ? null : interpolate(text.score, { score: formatScore(item.score) }),
  ]
    .filter(Boolean)
    .join(' · ')
}

export function nextOf(items: readonly WaitingFeedbackItem[], id: string): WaitingFeedbackItem | null {
  const at = items.findIndex((item) => item.id === id)
  return items[at + 1] ?? items[at - 1] ?? null
}

export function footHint(review: WaitingFeedback, item: WaitingFeedbackItem): string {
  if (item.sendsAt) {
    return interpolate(text.sendsAlone[review.channel], { time: formatClock(new Date(item.sendsAt)) })
  }
  return text.goesBy[review.channel]
}

function Top({
  openingId,
  title,
  children,
}: {
  openingId: string
  title: string | null
  children?: ReactNode
}) {
  return (
    <header className="e-top">
      <nav aria-label={messages.opening.breadcrumb} className="rc-crumb">
        <Link className="rc-crumb-link" to="/openings">
          {messages.openings.title}
        </Link>
        <CaretRight aria-hidden="true" />
        {title ? (
          <Link className="rc-crumb-link" to={`/openings/${openingId}`}>
            {title}
          </Link>
        ) : (
          <i className="sk-bone rc-bone-crumb" aria-hidden="true" />
        )}
        <CaretRight aria-hidden="true" />
        <span aria-current="page">{text.title}</span>
      </nav>
      <ExampleDataTag />
      {children ? <div className="e-top-actions">{children}</div> : null}
    </header>
  )
}

function Row({
  item,
  selected,
  onSelect,
}: {
  item: WaitingFeedbackItem
  selected: boolean
  onSelect: () => void
}) {
  return (
    <li>
      <button
        type="button"
        className={selected ? 'ib-row rc-fb-row selected' : 'ib-row rc-fb-row'}
        aria-current={selected ? 'true' : undefined}
        onClick={onSelect}
      >
        <Avatar name={item.candidateName} />
        <span className="ib-row-main">
          <span className="ib-row-name">{item.candidateName}</span>
          <span className="ib-row-context">{factsOf(item)}</span>
          {item.failed ? (
            <span className="ib-row-state">
              <StatusDot status="risk" />
              {text.failedRow}
            </span>
          ) : item.sendsAt ? (
            <span className="ib-row-state">
              <StatusDot status="agent" />
              {interpolate(text.scheduledRow, { time: formatClock(new Date(item.sendsAt)) })}
            </span>
          ) : null}
        </span>
      </button>
    </li>
  )
}

function Letter({
  subject,
  label,
  value,
  onChange,
}: {
  subject: string
  label: string
  value: string
  onChange: (value: string) => void
}) {
  const ref = useAutoGrow(value)
  return (
    <div className="rc-fb-mail">
      <p className="rc-fb-subject">{subject}</p>
      <textarea
        ref={ref}
        className="rc-text-input"
        rows={1}
        maxLength={4000}
        aria-label={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  )
}

type Leaving = { item: WaitingFeedbackItem; at: number; text: string }

export function FeedbackReviewView({
  openingId,
  review,
  onSend,
  onHold,
  onKeep,
}: {
  openingId: string
  review: WaitingFeedback
  onSend: (id: string, text: string) => Promise<void>
  onHold: (id: string) => Promise<string | null>
  onKeep: (id: string) => Promise<void>
}) {
  const [items, setItems] = useState<readonly WaitingFeedbackItem[]>(() =>
    review.items.filter((item) => !item.approved),
  )
  const [texts, setTexts] = useState<Record<string, string>>({})
  const [selected, setSelected] = useState<string | null>(items[0]?.id ?? null)
  const [leaving, setLeaving] = useState<Leaving | null>(null)
  const [sent, setSent] = useState(0)
  const [busy, setBusy] = useState(false)
  const [keeping, setKeeping] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const letter = useRef<HTMLDivElement>(null)
  const headId = useId()
  const current = items.find((item) => item.id === selected) ?? items[0] ?? null
  const position = current ? items.indexOf(current) : -1
  const value = current ? (texts[current.id] ?? current.text) : ''
  const edited = items.filter((item) => (texts[item.id] ?? item.text) !== item.text).length
  const blocker = useBlocker(edited > 0)

  useEffect(() => {
    if (!leaving) return
    const timer = window.setTimeout(() => setLeaving(null), undoForMs)
    return () => window.clearTimeout(timer)
  }, [leaving])

  useEffect(() => {
    if (edited === 0) return
    const onLeave = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', onLeave)
    return () => window.removeEventListener('beforeunload', onLeave)
  }, [edited])

  const open = (id: string | null) => {
    setSelected(id)
    setKeeping(false)
    setError(null)
    letter.current?.scrollTo({ top: 0 })
  }
  const failure = (caught: unknown) =>
    setError(caught instanceof ApiError && caught.status === 409 ? text.gone : messages.actionFailed)
  const leave = (item: WaitingFeedbackItem) => {
    const next = nextOf(items, item.id)
    setItems((list) => list.filter((each) => each.id !== item.id))
    setTexts(({ [item.id]: _, ...others }) => others)
    open(next?.id ?? null)
  }
  const run = <T,>(action: () => Promise<T>, done: (result: T) => void) => {
    if (busy) return
    setBusy(true)
    setError(null)
    setNote(null)
    action()
      .then(done, failure)
      .finally(() => setBusy(false))
  }
  const send = () => {
    if (!current || !value.trim()) return
    const item = current
    const body = value.trim()
    run(
      () => onSend(item.id, body),
      () => {
        setLeaving({ item, at: position, text: body })
        setSent((count) => count + 1)
        leave(item)
      },
    )
  }
  const undo = () => {
    if (!leaving) return
    const { item, at, text: body } = leaving
    run(
      () => onHold(item.id),
      (sendsAt) => {
        setLeaving(null)
        setSent((count) => count - 1)
        setItems((list) => [...list.slice(0, at), { ...item, sendsAt }, ...list.slice(at)])
        if (body !== item.text) setTexts((before) => ({ ...before, [item.id]: body }))
        open(item.id)
      },
    )
  }
  const keep = () => {
    if (!current) return
    const item = current
    run(
      () => onKeep(item.id),
      () => {
        setNote(interpolate(text.kept, { name: firstName(item.candidateName) }))
        leave(item)
      },
    )
  }

  const bar = (
    <Top openingId={openingId} title={review.openingTitle}>
      <p className="rc-text-status" role="status">
        {leaving ? (
          <>
            {interpolate(text.leaving, { name: firstName(leaving.item.candidateName) })}
            <button type="button" className="rc-undo rc-text-undo" disabled={busy} onClick={undo}>
              {messages.opening.undo}
            </button>
          </>
        ) : (
          note
        )}
      </p>
    </Top>
  )

  if (!current) {
    return (
      <>
        {bar}
        <div className="e-body rc-fb-empty">
          <EmptyState
            icon={CheckCircle}
            title={text.empty.title}
            text={sent > 0 ? plural(sent, text.empty.sent) : text.empty.text}
            action={<ButtonLink to={rejectionsPath(openingId)}>{text.empty.action}</ButtonLink>}
          />
          {error ? (
            <p className="rc-error" role="alert">
              {error}
            </p>
          ) : null}
        </div>
      </>
    )
  }

  const name = firstName(current.candidateName)
  const more = items.length > 1
  return (
    <>
      {bar}
      <h1 className="e-visually-hidden">
        {text.title}: {review.openingTitle}
      </h1>
      <div className="rc-fb">
        <section className="ib-list rc-fb-list" aria-label={text.list}>
          <ul className="ib-rows">
            {items.map((item) => (
              <Row
                key={item.id}
                item={item}
                selected={item.id === current.id}
                onSelect={() => open(item.id)}
              />
            ))}
          </ul>
        </section>
        <section className="rc-fb-open" aria-labelledby={headId}>
          <div ref={letter} className="rc-fb-letter">
            <div className="rc-fb-page">
              <header className="rc-fb-head">
                <div className="rc-fb-who">
                  <h2 id={headId}>
                    <Link to={`/openings/${openingId}/applications/${current.id}`}>
                      {current.candidateName}
                    </Link>
                  </h2>
                  <p className="rc-fb-facts">{factsOf(current)}</p>
                </div>
                {more ? (
                  <div className="rc-fb-steps">
                    <Button
                      size="sm"
                      variant="quiet"
                      aria-label={text.previous}
                      disabled={position === 0}
                      onClick={() => open(items[position - 1]?.id ?? null)}
                    >
                      <CaretLeft aria-hidden="true" />
                    </Button>
                    <span className="e-num">
                      {interpolate(text.position, { at: position + 1, total: items.length })}
                    </span>
                    <Button
                      size="sm"
                      variant="quiet"
                      aria-label={text.next}
                      disabled={position === items.length - 1}
                      onClick={() => open(items[position + 1]?.id ?? null)}
                    >
                      <CaretRight aria-hidden="true" />
                    </Button>
                  </div>
                ) : null}
              </header>
              {current.reason ? <p className="rc-fb-reason">{current.reason}</p> : null}
              <Letter
                key={current.id}
                subject={review.subject}
                label={interpolate(text.label, { name })}
                value={value}
                onChange={(next) => setTexts((before) => ({ ...before, [current.id]: next }))}
              />
            </div>
          </div>
          <footer className="rc-fb-foot">
            {error || current.failed ? (
              <p className="rc-error" role={error ? 'alert' : undefined}>
                {error ?? text.failedHint}
              </p>
            ) : null}
            <p className="rc-fb-hint">
              {footHint(review, current)} <span className="rc-fb-hint-edit">{text.edit}</span>
            </p>
            <ConfirmPopover
              open={keeping}
              onOpenChange={setKeeping}
              trigger={
                <Button variant="quiet" disabled={busy}>
                  {text.keep}
                </Button>
              }
              title={interpolate(text.keepTitle, { name })}
              text={text.keepText}
              confirmLabel={text.keepConfirm}
              cancelLabel={messages.application.cancel}
              busy={busy}
              onConfirm={keep}
            />
            <Button variant="primary" disabled={busy || !value.trim()} onClick={send}>
              {more ? text.sendNext : text.send}
            </Button>
          </footer>
        </section>
      </div>
      <AlertDialog
        open={blocker.state === 'blocked'}
        onOpenChange={(next) => {
          if (!next) blocker.reset?.()
        }}
        title={text.leave.title}
        text={plural(edited, text.leave.text)}
        confirmLabel={text.leave.confirm}
        cancelLabel={text.leave.cancel}
        onConfirm={() => blocker.proceed?.()}
      />
    </>
  )
}

const boneRows = ['a', 'b', 'c'] as const
const boneLines = ['96%', '88%', '92%', '40%', '94%', '72%'] as const

export function FeedbackReviewLoading({ openingId }: { openingId: string }) {
  return (
    <>
      <Top openingId={openingId} title={null} />
      <div className="rc-fb sk" role="status" aria-busy="true" aria-label={messages.loading}>
        <div className="ib-list rc-fb-list" aria-hidden="true">
          {boneRows.map((row) => (
            <div key={row} className="ib-bones-row">
              <i className="sk-bone rc-fb-avatar-bone" />
              <span className="ib-bones-lines">
                <i className="sk-bone rc-fb-name-bone" />
                <i className="sk-bone rc-fb-facts-bone" />
              </span>
            </div>
          ))}
        </div>
        <div className="rc-fb-open" aria-hidden="true">
          <div className="rc-fb-letter">
            <div className="rc-fb-page">
              <i className="sk-bone rc-fb-title-bone" />
              <i className="sk-bone rc-fb-facts-bone" />
              <div className="rc-fb-mail">
                {boneLines.map((width) => (
                  <i key={width} className="sk-bone rc-fb-line-bone" style={{ width }} />
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  )
}

export function FeedbackReviewPage() {
  const { openingId = '' } = useParams()
  const { client } = useRecruiting()
  const load = useCallback(() => client.getWaitingFeedback(openingId), [client, openingId])
  const { state, reload } = useLoader(load)

  useEffect(() => {
    document.title = pageTitle(text.title)
  }, [])

  if (state.status === 'loading') return <FeedbackReviewLoading openingId={openingId} />
  if (state.status === 'error') {
    const status = state.error instanceof ApiError ? state.error.status : null
    return (
      <>
        <Top openingId={openingId} title={null} />
        {status === 403 ? (
          <div className="e-body">
            <EmptyState
              icon={LockSimple}
              title={text.forbidden.title}
              text={text.forbidden.text}
              action={
                <ButtonLink to={`/openings/${openingId}`}>{messages.rejections.backToOpening}</ButtonLink>
              }
            />
          </div>
        ) : status === 404 ? (
          <div className="e-body">
            <EmptyState
              icon={LockSimple}
              title={messages.opening.notFound.title}
              text={messages.opening.notFound.text}
              action={<ButtonLink to="/openings">{messages.opening.backToOpenings}</ButtonLink>}
            />
          </div>
        ) : (
          <LoadError onRetry={reload} />
        )}
      </>
    )
  }
  return (
    <FeedbackReviewView
      openingId={openingId}
      review={state.data}
      onSend={(id, body) => client.sendFeedback(id, body)}
      onHold={(id) => client.holdFeedback(id)}
      onKeep={(id) => client.keepCandidate(id)}
    />
  )
}
