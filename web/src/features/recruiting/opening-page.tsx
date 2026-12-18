import {
  ArrowSquareOut,
  CaretRight,
  Check,
  CheckCircle,
  MagnifyingGlass,
  ProhibitInset,
  SlidersHorizontal,
} from '@phosphor-icons/react'
import {
  type CSSProperties,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Link, useParams } from 'react-router'
import { ApiError } from '../../api/fetch-json.js'
import { interpolate, plural } from '../../i18n/format.js'
import { useSession } from '../../session/session-context.js'
import { pageTitle } from '../../shell/page-header.js'
import { AiMark, AiTag, RollNumber, StreamText, useElapsed } from '../../ui/ai.js'
import { AlertDialog } from '../../ui/alert-dialog.js'
import { Avatar } from '../../ui/avatar.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import type {
  Activity,
  Decision,
  OpeningDetail,
  OpeningRequest,
  OpeningStage,
  OutreachDraft,
  Prospect,
  SendRoom,
  StageActor,
} from './api/schemas.js'
import { AskAgent } from './ask-agent.js'
import { DraftLeader, type LeaderHandlers } from './draft-leader.js'
import { daysSince, formatClockOrDay, formatDueDate, formatNumber, formatPay, localDate } from './format.js'
import { InternalMatchesSection } from './internal-matches.js'
import { MailboxNotice, MailboxPrompt } from './mailbox.js'
import { messages } from './messages.js'
import { workplaceOf } from './opening-request.js'
import { OutreachReview } from './outreach-review.js'
import { AgentMark, ExampleDataTag, LoadError, Loading, useRecruiting } from './recruiting-context.js'
import { canReviewRejections, rejectionsPath } from './rejections-page.js'
import { useLoader } from './use-loader.js'

const text = messages.opening

const refreshMs = 3_000
const workingRefreshMs = 2_000
const sendDelayMs = 10_000

export type OutreachHandlers = {
  load: () => Promise<Prospect[]>
  room: () => Promise<SendRoom>
  edit: (prospectId: string, draft: OutreachDraft) => Promise<Prospect>
  discard: (prospectId: string) => void
  contacted: (prospectId: string) => Promise<Prospect>
  send: (decision: Decision, prospectIds: string[]) => void
}

export type SearchState = { status: 'idle' } | { status: 'working'; startedAt: number } | { status: 'failed' }

function SearchTask({ startedAt }: { startedAt: number }) {
  const seconds = useElapsed(startedAt)
  return (
    <li className="rc-rail-task">
      <AiMark state="working" />
      <div>
        <p className="rc-rail-task-title">
          <span className="e-ai-shimmer">{text.rail.searching}</span>
        </p>
        <p className="rc-rail-task-sub rc-rail-elapsed e-num" role="timer" aria-live="off">
          {interpolate(text.rail.seconds, { seconds: String(seconds) })}
        </p>
      </div>
    </li>
  )
}

export type Sending = { decisionId: string; count: number; kind: 'feedback' | 'outreach' }

export function canSearch(
  opening: OpeningDetail,
  session: { person: { id: string }; roles: string[] },
): boolean {
  if (opening.status !== 'open') return false
  return (
    session.roles.some((role) => role === 'people_team' || role === 'admin') ||
    session.person.id === opening.manager.id
  )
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

export function withRequest(detail: OpeningDetail, request: OpeningRequest): OpeningDetail {
  return { ...detail, requests: [request, ...detail.requests.filter((item) => item.id !== request.id)] }
}

export function retrying(detail: OpeningDetail, requestId: string): OpeningDetail {
  return {
    ...detail,
    requests: detail.requests.map((request) =>
      request.id === requestId ? { ...request, status: 'working' as const } : request,
    ),
  }
}

export function isWorking(detail: OpeningDetail): boolean {
  return detail.requests.some((request) => request.status === 'working')
}

export function exitsLine(exits: OpeningDetail['exits']): string[] {
  const left =
    exits.withFeedback >= exits.total
      ? plural(exits.total, text.exits.allWithFeedback)
      : exits.withFeedback === 0
        ? plural(exits.total, text.exits.noneWithFeedback)
        : interpolate(text.exits.someWithFeedback, {
            total: formatNumber(exits.total),
            withFeedback: formatNumber(exits.withFeedback),
          })
  const right = plural(exits.feedbackWaiting, text.exits.waiting)
  return right ? [left, right] : [left]
}

export function Actor({ actor }: { actor: StageActor }) {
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
      <Avatar name={actor.person.name} personId={actor.person.id} size="sm" />
      {firstName(actor.person.name)}
    </span>
  )
}

function Stage({ stage, changed = false }: { stage: OpeningStage; changed?: boolean }) {
  return (
    <li className={stage.actor.type === 'person' ? 'rc-stage person' : 'rc-stage'}>
      <h3 className="rc-stage-name">{stage.name}</h3>
      <p className={changed ? 'rc-stage-count e-num e-flash' : 'rc-stage-count e-num'}>
        <RollNumber value={stage.count}>{formatNumber(stage.count)}</RollNumber>
      </p>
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

export function FeedbackPreview({
  title,
  preview,
  busy,
  onConfirm,
  onBack,
}: {
  title: string
  preview: NonNullable<Decision['preview']>
  busy: boolean
  onConfirm: () => void
  onBack: () => void
}) {
  const titleId = useId()
  const name = firstName(preview.to)
  return (
    <article className="rc-decision" aria-labelledby={titleId}>
      <h3 id={titleId} className="rc-decision-title">
        {title}
      </h3>
      <figure className="rc-preview">
        <figcaption className="rc-preview-by">
          <AiMark />
          {text.preview.by}
        </figcaption>
        <blockquote aria-label={preview.kind === 'outreach' ? text.outreach.listLabel : text.preview.label}>
          {preview.body}
        </blockquote>
      </figure>
      <p className="rc-decision-detail">
        {preview.more > 0
          ? interpolate(text.preview.toMany[preview.channel], {
              name,
              more: plural(preview.more, text.preview.more),
            })
          : interpolate(text.preview.to[preview.channel], { name })}
      </p>
      <div className="rc-decision-actions">
        <Button size="sm" variant="primary" disabled={busy} onClick={onConfirm}>
          {text.preview.confirm}
        </Button>
        <Button size="sm" disabled={busy} onClick={onBack}>
          {text.preview.back}
        </Button>
      </div>
    </article>
  )
}

function OutreachStep({
  decision,
  busy,
  handlers,
  onBack,
}: {
  decision: Decision
  busy: boolean
  handlers: OutreachHandlers
  onBack: () => void
}) {
  const [state, setState] = useState<
    | { status: 'loading' }
    | { status: 'failed' }
    | { status: 'ready'; prospects: Prospect[]; room: SendRoom | null }
  >({ status: 'loading' })
  const { load, room } = handlers
  useEffect(() => {
    let live = true
    Promise.all([load(), room().catch(() => null)]).then(
      ([prospects, today]) => live && setState({ status: 'ready', prospects, room: today }),
      () => live && setState({ status: 'failed' }),
    )
    return () => {
      live = false
    }
  }, [load, room])
  if (state.status !== 'ready') {
    return (
      <article className="rc-decision" aria-busy={state.status === 'loading'}>
        <h3 className="rc-decision-title">{decision.title}</h3>
        <p className="rc-decision-detail" role="status">
          {state.status === 'loading' ? text.outreach.loading : text.outreach.loadFailed}
        </p>
        <div className="rc-decision-actions">
          <Button size="sm" onClick={onBack}>
            {text.preview.back}
          </Button>
        </div>
      </article>
    )
  }
  return (
    <OutreachReview
      prospects={state.prospects}
      room={state.room}
      busy={busy}
      onEdit={handlers.edit}
      onDiscard={handlers.discard}
      onContacted={handlers.contacted}
      onSend={(ids) => handlers.send(decision, ids)}
      onBack={onBack}
    />
  )
}

const LONG_BRIEF = 280
export const OPENING_ASK_ID = 'opening-ask'

export const openingConfirmText = (listed: boolean) =>
  listed ? text.brief.confirmListed : text.brief.confirmUnlisted

export function focusOpeningAsk() {
  const input = document.getElementById(OPENING_ASK_ID)
  if (!(input instanceof HTMLInputElement)) return
  const box = input.closest('form') ?? input
  const smooth = !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  box.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'center' })
  input.focus({ preventScroll: true })
  box.classList.remove('e-flash')
  void (box as HTMLElement).offsetWidth
  box.classList.add('e-flash')
  box.addEventListener('animationend', () => box.classList.remove('e-flash'), { once: true })
}

export function canChangeLeader(roles: readonly string[]): boolean {
  return roles.some((role) => role === 'people_team' || role === 'admin')
}

export function DecisionBrief({ brief }: { brief: NonNullable<Decision['brief']> }) {
  const textId = useId()
  const [open, setOpen] = useState(false)
  const long = brief.summary.length > LONG_BRIEF
  const facts = [
    workplaceOf(brief.workplace),
    brief.contract ? messages.openingRequest.contract[brief.contract] : null,
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <div className="rc-decision-brief">
      <p className="rc-decision-facts">{facts}</p>
      <p
        id={textId}
        className={long && !open ? 'rc-decision-brief-text is-clamped' : 'rc-decision-brief-text'}
      >
        {brief.summary}
      </p>
      {long ? (
        <button
          type="button"
          className="rc-decision-brief-more"
          aria-expanded={open}
          aria-controls={textId}
          onClick={() => setOpen(!open)}
        >
          {open ? text.brief.less : text.brief.more}
        </button>
      ) : null}
      <AiTag>
        <span className="rc-decision-ai">
          <AiMark />
          {text.brief.byAi}
        </span>
      </AiTag>
    </div>
  )
}

function AdjustHint() {
  return (
    <p className="rc-decision-detail">
      {text.brief.adjustBefore}
      <a
        className="rc-decision-adjust"
        href={`#${OPENING_ASK_ID}`}
        onClick={(event) => {
          event.preventDefault()
          focusOpeningAsk()
        }}
      >
        {text.brief.adjustLink}
      </a>
      {text.brief.adjustAfter}
    </p>
  )
}

function DecisionCard({
  decision,
  busy,
  lead = false,
  fresh = false,
  outreach,
  leader,
  onDecide,
}: {
  decision: Decision
  busy: boolean
  lead?: boolean
  fresh?: boolean
  outreach?: OutreachHandlers
  leader?: LeaderHandlers
  onDecide: (decision: Decision, optionId: string) => void
}) {
  const titleId = useId()
  const [previewing, setPreviewing] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const preview = decision.preview
  const brief = decision.brief
  const primary = decision.options.find((option) => option.primary)
  if (preview?.kind === 'outreach' && previewing && outreach) {
    return (
      <OutreachStep decision={decision} busy={busy} handlers={outreach} onBack={() => setPreviewing(false)} />
    )
  }
  if (preview && previewing && primary) {
    return (
      <FeedbackPreview
        title={decision.title}
        preview={preview}
        busy={busy}
        onConfirm={() => onDecide(decision, primary.id)}
        onBack={() => setPreviewing(false)}
      />
    )
  }
  return (
    <article
      className={['rc-decision', lead ? 'rc-decision-lead' : '', fresh ? 'e-enter e-fresh' : '']
        .filter(Boolean)
        .join(' ')}
      aria-labelledby={titleId}
    >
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
      ) : decision.detail && !brief ? (
        <p className="rc-decision-detail">{decision.detail}</p>
      ) : null}
      {brief ? <DecisionBrief brief={brief} /> : null}
      {brief && leader ? <DraftLeader handlers={leader} /> : null}
      {brief ? <AdjustHint /> : null}
      <div className="rc-decision-actions">
        {decision.options.map((option) => (
          <Button
            key={option.id}
            size="sm"
            variant={option.primary && lead ? 'primary' : 'default'}
            disabled={busy}
            onClick={() => {
              if (preview && option.primary) setPreviewing(true)
              else if (brief && option.primary) setConfirming(true)
              else onDecide(decision, option.id)
            }}
          >
            {option.label}
          </Button>
        ))}
      </div>
      {brief && primary ? (
        <AlertDialog
          open={confirming}
          onOpenChange={setConfirming}
          title={text.brief.confirmTitle}
          text={openingConfirmText(brief.listed)}
          confirmLabel={primary.label}
          cancelLabel={text.brief.cancel}
          busy={busy}
          onConfirm={() => {
            setConfirming(false)
            onDecide(decision, primary.id)
          }}
        />
      ) : null}
    </article>
  )
}

export function workLine(stage: OpeningStage): string {
  if (stage.actor.type !== 'agent') return stage.name
  return plural(stage.now.active, text.rail.work[stage.actor.action])
}

export function stageColumns(count: number): number {
  if (count <= 0) return 1
  return Math.ceil(count / Math.ceil(count / 5))
}

export function liveStages(opening: OpeningDetail): OpeningStage[] {
  return opening.stages.filter((stage) => stage.actor.type === 'agent' && stage.now.active > 0)
}

export function splitByDay<Item extends { at: string }>(
  items: readonly Item[],
  now: Date,
): { today: Item[]; earlier: Item[] } {
  const day = localDate(now)
  const today = items.filter((item) => localDate(new Date(item.at)) === day)
  return { today, earlier: items.filter((item) => !today.includes(item)) }
}

export type FeedItem =
  | { type: 'activity'; at: string; activity: Activity }
  | { type: 'request'; at: string; request: OpeningRequest }

export function feedOf(opening: OpeningDetail): FeedItem[] {
  return [
    ...opening.activity.map((activity) => ({ type: 'activity' as const, at: activity.at, activity })),
    ...opening.requests.map((request) => ({ type: 'request' as const, at: request.at, request })),
  ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
}

export function freshActivity(before: OpeningDetail, after: OpeningDetail): string[] {
  const seen = new Map(before.activity.map((item) => [item.id, item.summary]))
  const status = new Map(before.requests.map((request) => [request.id, request.status]))
  return [
    ...after.activity.filter((item) => seen.get(item.id) !== item.summary).map((item) => item.id),
    ...after.requests
      .filter((request) => status.get(request.id) !== request.status)
      .map((request) => request.id),
  ]
}

export function changedStages(before: OpeningDetail, after: OpeningDetail): string[] {
  const counts = new Map(before.stages.map((stage) => [stage.id, stage.count]))
  return after.stages
    .filter((stage) => counts.has(stage.id) && counts.get(stage.id) !== stage.count)
    .map((s) => s.id)
}

function RailEvent({
  openingId,
  activity,
  now,
  fresh,
  busy,
  onUndo,
}: {
  openingId: string
  activity: Activity
  now: Date
  fresh: boolean
  busy: boolean
  onUndo: (activity: Activity) => void
}) {
  const line = useRef<HTMLParagraphElement>(null)
  const [open, setOpen] = useState(false)
  const [overflows, setOverflows] = useState(false)
  useLayoutEffect(() => {
    const element = line.current
    if (!element || open) return
    setOverflows(element.scrollHeight > element.clientHeight + 1)
  }, [open])
  return (
    <li className={fresh ? 'rc-ev e-enter e-fresh' : 'rc-ev'}>
      <time className="rc-ev-time" dateTime={activity.at}>
        {formatClockOrDay(activity.at, now)}
      </time>
      <div className="rc-ev-text">
        <p ref={line} className={open ? undefined : 'rc-ev-clamp'}>
          {activity.summary}
        </p>
        {overflows && !open ? (
          <button type="button" className="rc-undo" aria-expanded="false" onClick={() => setOpen(true)}>
            {text.rail.readAll}
          </button>
        ) : activity.clipped && activity.applicationId ? (
          <Link
            className="rc-undo"
            to={`/openings/${openingId}/applications/${activity.applicationId}`}
            aria-label={interpolate(text.rail.readAllLabel, { summary: activity.summary })}
          >
            {text.rail.readOnApplication}
          </Link>
        ) : null}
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
      </div>
    </li>
  )
}

function RailRequest({
  request,
  now,
  fresh,
  busy,
  onRetry,
}: {
  request: OpeningRequest
  now: Date
  fresh: boolean
  busy: boolean
  onRetry: (request: OpeningRequest) => void
}) {
  const item = useRef<HTMLLIElement>(null)
  const justSent = fresh && request.status === 'working'
  useEffect(() => {
    if (justSent) item.current?.scrollIntoView?.({ block: 'nearest' })
  }, [justSent])
  const author = request.author ? firstName(request.author.name) : text.rail.someone
  return (
    <li ref={item} className={fresh ? 'rc-ev rc-req e-enter e-fresh' : 'rc-ev rc-req'}>
      <time className="rc-ev-time" dateTime={request.at}>
        {formatClockOrDay(request.at, now)}
      </time>
      <div className="rc-req-body">
        <p className="rc-req-person">
          <Avatar name={request.author?.name ?? author} personId={request.author?.id} size="sm" />
          <span>
            <b className="rc-req-who">{author}</b> {request.text}
          </span>
        </p>
        <div className="rc-req-reply" aria-live="polite">
          {request.status === 'working' ? (
            <p className="rc-req-ai">
              <AiMark state="working" className="rc-req-mark" />
              <span className="e-ai-shimmer">{text.rail.answering}</span>
            </p>
          ) : request.status === 'failed' || !request.answer ? (
            <p className="rc-req-failed">
              {text.rail.answerFailed}{' '}
              <button
                type="button"
                className="rc-undo"
                disabled={busy}
                aria-label={interpolate(text.rail.retryLabel, { text: request.text })}
                onClick={() => onRetry(request)}
              >
                {text.rail.retry}
              </button>
            </p>
          ) : (
            <p className="rc-req-ai">
              <AiMark className="rc-req-mark" />
              <span>{fresh ? <StreamText text={request.answer} /> : request.answer}</span>
            </p>
          )}
        </div>
      </div>
    </li>
  )
}

export function AgentRail({
  opening,
  now,
  fresh = [],
  busy = false,
  onUndo,
  onRetry,
  onAsk,
  search = null,
  onSearch = () => {},
}: {
  opening: OpeningDetail
  now: Date
  fresh?: readonly string[]
  busy?: boolean
  onUndo: (activity: Activity) => void
  onRetry: (request: OpeningRequest) => void
  onAsk: (text: string) => Promise<void>
  search?: SearchState | null
  onSearch?: () => void
}) {
  const headingId = useId()
  const searching = search?.status === 'working'
  const live = liveStages(opening)
  const { today, earlier } = splitByDay(feedOf(opening), now)
  const actionsToday = today.filter((item) => item.type === 'activity').length
  const groups = [
    { key: 'today', label: text.rail.today, items: today },
    { key: 'earlier', label: text.rail.earlier, items: earlier },
  ].filter((group) => group.items.length > 0)
  return (
    <aside className="rc-rail" aria-labelledby={headingId}>
      <header className="rc-rail-head">
        <AiMark size="lg" state={live.length > 0 || isWorking(opening) || searching ? 'working' : 'idle'} />
        <h2 id={headingId}>{text.agentFeed}</h2>
        {search && !searching ? (
          <Button size="sm" disabled={busy} onClick={onSearch}>
            <MagnifyingGlass aria-hidden="true" />
            {text.rail.search}
          </Button>
        ) : (
          <span className="rc-rail-count e-num">{plural(actionsToday, text.rail.actionsToday)}</span>
        )}
      </header>
      <div className="rc-rail-body">
        {search?.status === 'failed' ? (
          <p className="rc-error" role="alert">
            {text.rail.searchFailed}
          </p>
        ) : null}
        {live.length > 0 || search?.status === 'working' ? (
          <section aria-label={text.rail.now}>
            <h3 className="rc-rail-label">{text.rail.now}</h3>
            <ul className="rc-rail-now">
              {search?.status === 'working' ? <SearchTask startedAt={search.startedAt} /> : null}
              {live.map((stage) => (
                <li key={stage.id} className="rc-rail-task">
                  <AiMark state="working" />
                  <div>
                    <p className="rc-rail-task-title">
                      <span className="e-ai-shimmer">{workLine(stage)}</span>
                    </p>
                    <p className="rc-rail-task-sub">
                      {stage.now.detail ? `${stage.name} · ${stage.now.detail}` : stage.name}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {groups.length === 0 ? <p className="e-muted">{text.agentFeedEmpty}</p> : null}
        {groups.map((group) => (
          <section key={group.key} aria-label={group.label}>
            <h3 className="rc-rail-label">{group.label}</h3>
            <ul className="rc-rail-feed">
              {group.items.map((item) =>
                item.type === 'request' ? (
                  <RailRequest
                    key={item.request.id}
                    request={item.request}
                    now={now}
                    fresh={fresh.includes(item.request.id)}
                    busy={busy}
                    onRetry={onRetry}
                  />
                ) : (
                  <RailEvent
                    key={item.activity.id}
                    openingId={opening.id}
                    activity={item.activity}
                    now={now}
                    fresh={fresh.includes(item.activity.id)}
                    busy={busy}
                    onUndo={onUndo}
                  />
                ),
              )}
            </ul>
          </section>
        ))}
      </div>
      <div className="rc-rail-ask">
        <AskAgent
          label={text.ask}
          placeholder={text.askPlaceholder}
          sent={text.askSent}
          sentForMs={2_000}
          inputId={OPENING_ASK_ID}
          onAsk={onAsk}
        />
      </div>
    </aside>
  )
}

export function OpeningView({
  opening,
  now,
  busy = false,
  failed = false,
  showRejections = false,
  notice,
  sent = 0,
  sending = null,
  onCancelSend = () => {},
  fresh = [],
  changed = [],
  onDecide,
  onUndo,
  onRetry = () => {},
  onAsk,
  sentKind = 'feedback',
  outreach,
  search = null,
  onSearch,
  internal = null,
  leader,
}: {
  opening: OpeningDetail
  leader?: LeaderHandlers
  internal?: ReactNode
  now: Date
  busy?: boolean
  failed?: boolean
  showRejections?: boolean
  notice?: ReactNode
  sent?: number
  sentKind?: Sending['kind']
  outreach?: OutreachHandlers
  search?: SearchState | null
  onSearch?: () => void
  sending?: Sending | null
  onCancelSend?: () => void
  fresh?: readonly string[]
  changed?: readonly string[]
  onDecide: (decision: Decision, optionId: string) => void
  onUndo: (activity: Activity) => void
  onRetry?: (request: OpeningRequest) => void
  onAsk: (text: string) => Promise<void>
}) {
  const decisions = opening.decisions.filter((decision) => decision.id !== sending?.decisionId)
  const { goal } = opening
  const meta = [
    opening.manager.name,
    opening.team,
    opening.pay ? formatPay(opening.pay) : null,
    plural(daysSince(opening.openedAt, now), text.openedAgo),
  ].filter(Boolean)
  const emptySlots = Math.max(0, goal.target - goal.candidates.length)

  const nothingWaiting = decisions.length === 0 && !sending && sent === 0
  const withYou = (
    <section
      className={nothingWaiting ? 'rc-with-you is-empty' : 'rc-with-you'}
      aria-labelledby="rc-with-you"
    >
      <h2 id="rc-with-you" className="rc-h">
        {text.withYou}
        {nothingWaiting ? null : ' '}
        {nothingWaiting ? null : (
          <span className="rc-h-count e-muted e-num">
            <RollNumber value={decisions.length}>{String(decisions.length)}</RollNumber>
          </span>
        )}
      </h2>
      {sending ? (
        <p className="rc-outcome rc-sent" role="status">
          {plural(
            sending.count,
            sending.kind === 'outreach' ? text.preview.outreachSending : text.preview.sending,
          )}
          <button type="button" className="rc-undo" onClick={onCancelSend}>
            {text.undo}
          </button>
        </p>
      ) : null}
      {sent > 0 ? (
        <p className="rc-outcome rc-sent" role="status">
          <Check aria-hidden="true" />
          {plural(sent, sentKind === 'outreach' ? text.preview.outreachSent : text.preview.sent)}
        </p>
      ) : null}
      {decisions.length === 0 ? (
        <div className="rc-with-you-empty">
          <CheckCircle aria-hidden="true" />
          <p>
            <b>{text.withYouEmpty}</b>
            <span className="e-muted">{text.withYouEmptyText}</span>
          </p>
        </div>
      ) : (
        decisions.map((decision, index) => (
          <DecisionCard
            key={decision.id}
            decision={decision}
            busy={busy}
            lead={index === 0}
            fresh={fresh.includes(decision.id)}
            outreach={outreach}
            leader={leader}
            onDecide={onDecide}
          />
        ))
      )}
    </section>
  )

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
              className="e-btn e-btn-default"
              href={`/careers/${opening.publicSlug}`}
              target="_blank"
              rel="noreferrer"
            >
              <ArrowSquareOut aria-hidden="true" />
              {text.publicPage}
            </a>
          ) : null}
          {showRejections ? (
            <ButtonLink to={rejectionsPath(opening.id)}>
              <ProhibitInset aria-hidden="true" />
              {messages.rejections.action}
            </ButtonLink>
          ) : null}
          <ButtonLink to={`/openings/${opening.id}/setup`}>
            <SlidersHorizontal aria-hidden="true" />
            {text.howItRuns}
          </ButtonLink>
        </div>
      </header>
      <div className="rc-opening-grid">
        <div className="rc-opening-main">
          <div className="rc-hero">
            <div className="rc-hero-head">
              <h1 className="e-h1">{opening.title}</h1>
              <section className="rc-target" aria-label={text.goalLabel}>
                <p>
                  {goal.dueDate
                    ? interpolate(text.goalDue, { date: formatDueDate(goal.dueDate) })
                    : text.goalNoDue}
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
            <p className="rc-hero-meta">
              <Avatar name={opening.manager.name} personId={opening.manager.id} size="sm" />
              <span className="rc-hero-meta-text">{meta.join(' · ')}</span>
            </p>
          </div>
          <div className="e-body rc-opening">
            {nothingWaiting ? null : withYou}
            {notice}
            <ol
              className="rc-stages"
              aria-label={text.stagesLabel}
              style={{ '--stage-cols': stageColumns(opening.stages.length) } as CSSProperties}
            >
              {opening.stages.map((stage) => (
                <Stage key={stage.id} stage={stage} changed={changed.includes(stage.id)} />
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
            {internal}
            {nothingWaiting ? withYou : null}
            {failed ? (
              <p className="rc-error" role="alert">
                {messages.actionFailed}
              </p>
            ) : null}
          </div>
        </div>
        <AgentRail
          opening={opening}
          now={now}
          fresh={fresh}
          busy={busy}
          onUndo={onUndo}
          onRetry={onRetry}
          onAsk={onAsk}
          search={search}
          onSearch={onSearch}
        />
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
  const session = useSession()
  const load = useCallback(() => client.getOpening(openingId), [client, openingId])
  const { state, reload, replace } = useLoader(load)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [sent, setSent] = useState<{ count: number; kind: Sending['kind'] }>({ count: 0, kind: 'feedback' })
  const [sending, setSending] = useState<Sending | null>(null)
  const [search, setSearch] = useState<SearchState>({ status: 'idle' })
  const held = useRef<{ run: () => Promise<unknown>; timer: ReturnType<typeof setTimeout> } | null>(null)
  const prospectActions = useMemo(
    () => ({
      load: () => client.listProspects(openingId),
      room: () => client.sendRoom(openingId),
      edit: (prospectId: string, draft: OutreachDraft) => client.editOutreach(prospectId, draft),
      discard: (prospectId: string) => {
        client.discardProspect(prospectId).catch(() => {})
      },
      contacted: (prospectId: string) => client.markContacted(prospectId),
    }),
    [client, openingId],
  )

  useEffect(() => {
    const flush = () => {
      const pending = held.current
      if (!pending) return
      held.current = null
      clearTimeout(pending.timer)
      pending.run().catch(() => {})
    }
    window.addEventListener('pagehide', flush)
    return () => {
      window.removeEventListener('pagehide', flush)
      flush()
    }
  }, [])
  const [fresh, setFresh] = useState<string[]>([])
  const [changed, setChanged] = useState<string[]>([])
  const title = state.status === 'ready' ? state.data.title : messages.openings.title
  const current = useRef<OpeningDetail | null>(null)
  current.current = state.status === 'ready' ? state.data : null
  const quiet = useRef(true)
  quiet.current = !busy
  const working = state.status === 'ready' && isWorking(state.data)

  useEffect(() => {
    const refresh = () => {
      const before = current.current
      if (!before || !quiet.current || document.visibilityState !== 'visible') return
      client.getOpening(openingId).then(
        (after) => {
          if (current.current !== before) return
          setFresh(freshActivity(before, after))
          setChanged(changedStages(before, after))
          replace(after)
        },
        () => {},
      )
    }
    const id = setInterval(refresh, working ? workingRefreshMs : refreshMs)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [client, openingId, replace, working])

  useEffect(() => {
    document.title = pageTitle(title)
  }, [title])

  if (state.status === 'loading') return <Loading shape="detail" />
  if (state.status === 'error') {
    if (state.error instanceof ApiError && state.error.status === 404) return <NotFoundOpening />
    return <LoadError onRetry={reload} />
  }

  const opening = state.data
  const hold = (decision: Decision, kind: Sending['kind'], count: number, run: () => Promise<unknown>) => {
    setSent({ count: 0, kind })
    const timer = setTimeout(() => {
      held.current = null
      setSending(null)
      act(
        () => run().then(() => setSent({ count, kind })),
        withoutDecision(current.current ?? opening, decision.id),
      )
    }, sendDelayMs)
    held.current = { run, timer }
    setSending({ decisionId: decision.id, count, kind })
  }
  const outreach: OutreachHandlers = {
    ...prospectActions,
    send: (decision, prospectIds) =>
      hold(decision, 'outreach', prospectIds.length, () => client.approveProspects(opening.id, prospectIds)),
  }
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
      showRejections={canReviewRejections(session.roles)}
      internal={
        canReviewRejections(session.roles) && opening.status === 'open' ? (
          <InternalMatchesSection openingId={opening.id} />
        ) : null
      }
      fresh={fresh}
      changed={changed}
      notice={
        <>
          <MailboxNotice />
          <MailboxPrompt opening={opening} />
        </>
      }
      sent={sent.count}
      sentKind={sent.kind}
      sending={sending}
      search={canSearch(opening, session) ? search : null}
      onSearch={() => {
        const startedAt = Date.now()
        setSearch({ status: 'working', startedAt })
        client
          .searchProspects(opening.id)
          .then(async () => {
            const before = current.current
            const after = await client.getOpening(opening.id)
            const known = new Set(before?.decisions.map((decision) => decision.id))
            setFresh([
              ...(before ? freshActivity(before, after) : []),
              ...after.decisions.filter((decision) => !known.has(decision.id)).map((decision) => decision.id),
            ])
            setSearch({ status: 'idle' })
            replace(after)
          })
          .catch(() => setSearch({ status: 'failed' }))
      }}
      outreach={outreach}
      leader={
        canChangeLeader(session.roles)
          ? {
              current: opening.manager,
              load: () => client.listLeaders(),
              change: (managerId) =>
                client.changeManager(opening.id, managerId).then((after) => {
                  replace(after)
                }),
            }
          : undefined
      }
      onCancelSend={() => {
        if (held.current) clearTimeout(held.current.timer)
        held.current = null
        setSending(null)
      }}
      onDecide={(decision, optionId) => {
        const preview = decision.preview
        if (!preview) {
          setSent({ count: 0, kind: 'feedback' })
          act(() => client.decide(decision.id, optionId), withoutDecision(opening, decision.id))
          return
        }
        hold(decision, preview.kind, preview.more + 1, () => client.decide(decision.id, optionId))
      }}
      onUndo={(activity) =>
        act(() => client.undoActivity(activity.id), withoutActivity(opening, activity.id))
      }
      onRetry={(request) =>
        act(
          () => client.retryRequest(opening.id, request.id).then(() => undefined),
          retrying(opening, request.id),
        )
      }
      onAsk={async (request) => {
        const created = await client.askAgent(opening.id, request)
        const latest = current.current
        if (!created || !latest) return
        setFresh([created.id])
        replace(withRequest(latest, created))
      }}
    />
  )
}
