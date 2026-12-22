import {
  ArrowsInLineHorizontal,
  ArrowsOutLineHorizontal,
  CaretRight,
  ChatCircleText,
  LockKey,
  MagnifyingGlass,
  NotePencil,
  TerminalWindow,
} from '@phosphor-icons/react'
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router'
import { ApiError } from '../../api/fetch-json.js'
import { interpolate, plural } from '../../i18n/format.js'
import { followsHiring } from '../../session/session.js'
import { useSession } from '../../session/session-context.js'
import { pageTitle } from '../../shell/page-header.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { Chip } from '../../ui/chip.js'
import { ChoiceGroup } from '../../ui/choice-group.js'
import { Composer } from '../../ui/composer.js'
import { CopyButton } from '../../ui/copy-button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { FilterTabs } from '../../ui/filter-tabs.js'
import { HelpTip } from '../../ui/help-tip.js'
import { RadioGroup } from '../../ui/radio-group.js'
import { StatusDot } from '../../ui/status-dot.js'
import type { RecruitingClient } from './api/client.js'
import {
  type CodingRemark,
  type LiveAgent,
  type LiveAttempt,
  type LiveSession,
  maxExtraMinutes,
  remarkLimits,
} from './api/schemas.js'
import { BroughtSetupButton } from './brought-setup.js'
import { formatDollars, parseDiff } from './coding.js'
import { codingPath } from './coding-nav.js'
import { DiffFileView } from './coding-page.js'
import {
  actionFailure,
  attemptStatusLabel,
  canEndAttempt,
  eventLine,
  extendChoices,
  extraRoom,
  isOpenAttempt,
  isTimeUp,
  lastTests,
  liveLog,
  liveRoomPath,
  liveStatus,
  minutesLeft,
  openFile,
  pasteCount,
  secondsIn,
  totalMinutes,
} from './live.js'
import { AgentCards, agentCards, agentLabel, agentNames } from './live-agents.js'
import { LiveBrowserPane } from './live-browser.js'
import { LiveFiles } from './live-files.js'
import { type AgentTag, TurnList } from './live-requests.js'
import { LiveTerminal } from './live-terminal.js'
import { messages } from './messages.js'
import { ExampleDataTag, LoadError, LoadingTop, useRecruiting } from './recruiting-context.js'
import { groupTurns, MAIN_AGENT, type Turn } from './turns.js'
import { useLoader } from './use-loader.js'

const text = messages.live

export type LiveTab = 'requests' | 'events' | 'code' | 'changes' | 'browser'
type Asking = 'message' | 'extend' | 'cut' | 'release' | 'end' | null

const SESSION_POLL_MS = 10_000
const AGENTS_POLL_MS = 5_000
const CLOCK_MS = 15_000

function timeClock(at: string): string {
  return new Date(at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
}

const joinNames = (names: string[]) => new Intl.ListFormat('pt-BR', { type: 'conjunction' }).format(names)

const firstName = (attempt: LiveAttempt) => attempt.candidateName.trim().split(/\s+/)[0] ?? ''

function Crumbs({ name, plain = false }: { name: string; plain?: boolean }) {
  if (plain)
    return (
      <header className="e-top">
        <p className="rc-crumb">
          <span aria-current="page">{name}</span>
        </p>
        <ExampleDataTag />
      </header>
    )
  return (
    <header className="e-top">
      <nav aria-label={messages.opening.breadcrumb} className="rc-crumb">
        <Link className="rc-crumb-link" to="/assessments">
          {messages.assessments.title}
        </Link>
        <CaretRight aria-hidden="true" />
        <Link className="rc-crumb-link" to={codingPath}>
          {messages.challenges.title}
        </Link>
        <CaretRight aria-hidden="true" />
        <span aria-current="page">{name}</span>
      </nav>
      <ExampleDataTag />
    </header>
  )
}

function Stats({ session, turns, now }: { session: LiveSession; turns: readonly Turn[]; now: Date }) {
  const { attempt, events } = session
  const open = isOpenAttempt(attempt)
  const tests = lastTests(events)
  return (
    <dl className="rc-live-stats">
      <div className="rc-live-stat">
        <dt>{text.stats.time}</dt>
        <dd className="e-num">
          <b>{open ? plural(minutesLeft(attempt, now), text.left) : attemptStatusLabel(attempt)}</b>{' '}
          <span className="rc-live-stat-of">
            {interpolate(text.stats.timeOf, { total: totalMinutes(attempt) })}
          </span>
          {attempt.extraMinutes > 0 ? (
            <Chip outlined>{interpolate(text.extra, { minutes: attempt.extraMinutes })}</Chip>
          ) : null}
        </dd>
      </div>
      <div className="rc-live-stat">
        <dt>{text.stats.tests}</dt>
        <dd className="e-num">
          {tests ? (
            <>
              <b>{tests.passed}</b>{' '}
              <span className="rc-live-stat-of">
                {interpolate(text.stats.testsOf, { total: tests.total })}
              </span>
            </>
          ) : (
            <span className="rc-live-stat-of">{text.stats.testsNone}</span>
          )}
        </dd>
      </div>
      <div className="rc-live-stat">
        <dt>{text.stats.requests}</dt>
        <dd className="e-num">
          <b>{turns.length}</b>
        </dd>
      </div>
      <div className="rc-live-stat">
        <dt>
          {text.stats.pastes}
          <HelpTip label={text.stats.pastesHelpLabel} text={text.stats.pastesHelp} side="below" />
        </dt>
        <dd className="e-num">
          <b>{pasteCount(events)}</b>
        </dd>
      </div>
      <div className="rc-live-stat">
        <dt>{text.stats.ai}</dt>
        <dd className="e-num">
          <b>{formatDollars(attempt.spentUsd)}</b>{' '}
          <span className="rc-live-stat-of">
            {interpolate(text.stats.aiOf, { budget: formatDollars(attempt.budgetUsd) })}
          </span>
          {attempt.aiCut ? <Chip outlined>{text.aiCut}</Chip> : null}
        </dd>
      </div>
    </dl>
  )
}

export function LiveControls({
  attempt,
  busy,
  initialAsking = null,
  onMessage,
  onExtend,
  onCut,
  onRelease,
  onEnd,
}: {
  attempt: LiveAttempt
  busy: boolean
  initialAsking?: Asking
  onMessage: (text: string) => Promise<boolean>
  onExtend: (minutes: number) => Promise<boolean>
  onCut: () => Promise<boolean>
  onRelease: () => Promise<boolean>
  onEnd: () => Promise<boolean>
}) {
  const [asking, setAsking] = useState<Asking>(initialAsking)
  const choices = extendChoices(attempt)
  const [draft, setDraft] = useState('')
  const [minutes, setMinutes] = useState<string>(String(choices.at(2) ?? choices.at(-1) ?? 5))
  const box = useRef<HTMLDivElement>(null)
  const returnTo = useRef<Exclude<Asking, null> | null>(null)
  const askId = useId()
  const chosen = choices.find((value) => String(value) === minutes) ?? choices.at(-1)

  useEffect(() => {
    if (asking) {
      box.current?.querySelector<HTMLElement>('[data-focus="first"]')?.focus()
      return
    }
    if (returnTo.current) {
      const back = box.current?.querySelector<HTMLButtonElement>(`[data-action="${returnTo.current}"]`)
      if (back && !back.disabled) back.focus()
      else document.querySelector<HTMLElement>('[data-live-notice]')?.focus()
      returnTo.current = null
    }
  }, [asking])

  const ask = (next: Exclude<Asking, null>) => {
    returnTo.current = next
    setAsking(next)
  }
  const close = () => setAsking(null)
  const finish = async (run: () => Promise<boolean>) => {
    if (await run()) setAsking(null)
  }

  if (!isOpenAttempt(attempt)) return null

  return (
    <div className="rc-live-controls" ref={box}>
      {asking === null ? (
        <fieldset className="rc-live-actions">
          <legend className="e-visually-hidden">{text.controls}</legend>
          <Button
            data-action="message"
            disabled={busy || attempt.status !== 'running'}
            onClick={() => ask('message')}
          >
            {text.message.open}
          </Button>
          <Button data-action="extend" disabled={busy || choices.length === 0} onClick={() => ask('extend')}>
            {text.extend}
          </Button>
          <Button data-action="cut" disabled={busy || attempt.aiCut} onClick={() => ask('cut')}>
            {text.cutAi}
          </Button>
          <Button
            data-action="release"
            disabled={busy || attempt.browserReleased}
            onClick={() => ask('release')}
          >
            {attempt.browserReleased ? text.released : text.release}
          </Button>
          <Button
            data-action="end"
            className="rc-live-end"
            disabled={busy || !canEndAttempt(attempt)}
            onClick={() => ask('end')}
          >
            {attempt.practice ? text.endPractice : text.end}
          </Button>
          {choices.length === 0 ? (
            <p className="rc-live-hint">{interpolate(text.extendMaxed, { max: maxExtraMinutes })}</p>
          ) : null}
        </fieldset>
      ) : asking === 'message' ? (
        <section className="rc-live-ask" aria-labelledby={askId}>
          <p id={askId} className="rc-live-ask-text">
            {interpolate(text.message.label, { name: attempt.candidateName })}
          </p>
          <Composer
            autoFocus
            busy={busy}
            value={draft}
            onChange={setDraft}
            maxLength={remarkLimits.message}
            label={interpolate(text.message.label, { name: attempt.candidateName })}
            placeholder={interpolate(text.message.placeholder, { name: firstName(attempt) })}
            sendLabel={text.message.send}
            hint={text.message.hint}
            onSubmit={() =>
              void finish(async () => {
                const sent = await onMessage(draft.trim())
                if (sent) setDraft('')
                return sent
              })
            }
          />
          <div className="rc-live-ask-actions">
            <Button disabled={busy} onClick={close}>
              {text.back}
            </Button>
          </div>
        </section>
      ) : (
        <section className="rc-live-ask" role="alertdialog" aria-modal="false" aria-labelledby={askId}>
          {asking === 'extend' ? (
            <>
              <p id={askId} className="rc-live-ask-text">
                {text.extendPick}
              </p>
              <RadioGroup
                label={text.extendPick}
                hideLabel
                look="pill"
                value={String(chosen)}
                onChange={setMinutes}
                options={choices.map((value) => ({ value: String(value), label: `${value} min` }))}
                hint={interpolate(text.extendRoom, { count: extraRoom(attempt), max: maxExtraMinutes })}
              />
              <div className="rc-live-ask-actions">
                <Button
                  data-focus="first"
                  variant="primary"
                  disabled={busy || chosen === undefined}
                  onClick={() => chosen !== undefined && void finish(() => onExtend(chosen))}
                >
                  {interpolate(text.extendConfirm, { minutes: chosen ?? 0 })}
                </Button>
                <Button disabled={busy} onClick={close}>
                  {text.back}
                </Button>
              </div>
            </>
          ) : (
            <>
              <p id={askId} className="rc-live-ask-text">
                {interpolate(
                  asking === 'cut'
                    ? text.cutAsk
                    : asking === 'release'
                      ? text.releaseAsk
                      : attempt.practice
                        ? text.endPracticeAsk
                        : text.endAsk,
                  { name: attempt.candidateName },
                )}
              </p>
              <div className="rc-live-ask-actions">
                <Button
                  variant="primary"
                  disabled={busy}
                  onClick={() =>
                    void finish(asking === 'cut' ? onCut : asking === 'release' ? onRelease : onEnd)
                  }
                >
                  {asking === 'cut' ? text.cutYes : asking === 'release' ? text.releaseYes : text.endYes}
                </Button>
                <Button data-focus="first" disabled={busy} onClick={close}>
                  {text.back}
                </Button>
              </div>
            </>
          )}
        </section>
      )}
    </div>
  )
}

function PaneFailed({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="rc-live-pane-empty">
      <p className="e-muted">{text.paneFailed}</p>
      <Button size="sm" onClick={onRetry}>
        {text.retry}
      </Button>
    </div>
  )
}

type PaneState<T> = { status: 'loading' } | { status: 'ready'; data: T } | { status: 'error' }

export function ChangesView({ diff }: { diff: string }) {
  const files = parseDiff(diff)
  if (files.length === 0) return <p className="rc-live-pane-note e-muted">{text.changes.empty}</p>
  return (
    <ul className="rc-diff">
      {files.map((file) => (
        <DiffFileView key={file.path} file={file} />
      ))}
    </ul>
  )
}

function ChangesPane({
  client,
  sessionId,
  practice,
  scopes,
}: {
  client: RecruitingClient
  sessionId: string
  practice: boolean
  scopes: { id: string; label: string }[]
}) {
  const [agent, setAgent] = useState(MAIN_AGENT)
  const [state, setState] = useState<PaneState<string>>({ status: 'loading' })
  const [round, setRound] = useState(0)
  const scope = scopes.some((item) => item.id === agent) ? agent : MAIN_AGENT
  useEffect(() => {
    let alive = true
    void round
    setState({ status: 'loading' })
    client.getAttemptChanges(sessionId, scope).then(
      (diff) => alive && setState({ status: 'ready', data: diff }),
      () => alive && setState({ status: 'error' }),
    )
    return () => {
      alive = false
    }
  }, [client, sessionId, scope, round])
  return (
    <>
      <div className="rc-live-bar">
        {scopes.length > 1 ? (
          <ChoiceGroup label={text.changes.whose} value={scope} onChange={setAgent} choices={scopes} />
        ) : null}
        <p className="e-muted">
          {scope !== MAIN_AGENT
            ? text.changes.sinceAgent
            : practice
              ? text.changes.sincePractice
              : text.changes.since}
        </p>
        <Button size="sm" disabled={state.status === 'loading'} onClick={() => setRound(round + 1)}>
          {text.changes.refresh}
        </Button>
      </div>
      <div className="rc-live-scroll">
        {state.status === 'loading' ? (
          <PaneBones />
        ) : state.status === 'error' ? (
          <PaneFailed onRetry={() => setRound(round + 1)} />
        ) : (
          <ChangesView diff={state.data} />
        )}
      </div>
    </>
  )
}

function PaneBones() {
  return (
    <div className="rc-live-pane-bones" role="status" aria-busy="true">
      <span className="e-visually-hidden">{messages.loading}</span>
      <i className="sk-bone" aria-hidden="true" />
      <i className="sk-bone" aria-hidden="true" />
      <i className="sk-bone" aria-hidden="true" />
    </div>
  )
}

function NoteBox({
  attempt,
  now,
  busy,
  onNote,
}: {
  attempt: LiveAttempt
  now: Date
  busy: boolean
  onNote: (text: string, atSeconds: number) => Promise<boolean>
}) {
  const titleId = useId()
  const [note, setNote] = useState('')
  const [pinned, setPinned] = useState<number | null>(null)
  const at = pinned ?? secondsIn(attempt, now)
  const write = (value: string) => {
    setNote(value)
    if (!value.trim()) setPinned(null)
    else if (pinned === null) setPinned(secondsIn(attempt, new Date()))
  }
  const save = async () => {
    if (!(await onNote(note.trim(), at))) return
    setNote('')
    setPinned(null)
  }
  return (
    <section className="rc-live-note" aria-labelledby={titleId}>
      <h2 id={titleId} className="rc-brief-label rc-live-note-title">
        {text.note.title}
        <HelpTip
          label={text.note.helpLabel}
          text={interpolate(text.note.help, { name: firstName(attempt) })}
          align="end"
          side="below"
        />
      </h2>
      <Composer
        busy={busy}
        value={note}
        onChange={write}
        maxLength={remarkLimits.note}
        label={text.note.title}
        placeholder={text.note.placeholder}
        sendLabel={text.note.send}
        hint={interpolate(text.note.hint, { minute: Math.floor(at / 60) })}
        onSubmit={() => void save()}
      />
    </section>
  )
}

function RemarkItem({
  remark,
  viewerId,
  attempt,
}: {
  remark: CodingRemark
  viewerId: string
  attempt: LiveAttempt
}) {
  const who = remark.authorId === viewerId ? text.timeline.you : (remark.authorName ?? text.timeline.someone)
  const Icon = remark.kind === 'note' ? NotePencil : ChatCircleText
  return (
    <li className="rc-live-remark">
      <p className="rc-live-remark-kind">
        <Icon aria-hidden="true" />
        {interpolate(text.remark[remark.kind], { name: firstName(attempt) })}
      </p>
      <p className="rc-live-remark-text">{remark.text}</p>
      <p className="rc-live-remark-by">
        {interpolate(text.remark.by, { who, minute: Math.floor(remark.atSeconds / 60) })}
      </p>
    </li>
  )
}

function Timeline({
  session,
  turns,
  tag,
  names,
  viewerId,
}: {
  session: LiveSession
  turns: readonly Turn[]
  tag: AgentTag
  names: Readonly<Record<string, string>>
  viewerId: string
}) {
  const log = liveLog(session, turns)
  if (log.length === 0)
    return (
      <p className="rc-live-pane-note e-muted">
        {session.attempt.practice ? text.timeline.emptyPractice : text.timeline.empty}
      </p>
    )
  return (
    <ol className="rc-live-events">
      {log.map((entry) => {
        if ('remark' in entry)
          return (
            <RemarkItem
              key={entry.remark.id}
              remark={entry.remark}
              viewerId={viewerId}
              attempt={session.attempt}
            />
          )
        if ('turn' in entry) {
          const name = tag(entry.turn.agent)
          return (
            <li key={entry.turn.id} className="rc-live-asked">
              <span>
                {name ? interpolate(text.timeline.askedAgent, { name }) : text.timeline.asked}
                <q>{entry.turn.prompt}</q>
              </span>
              <time className="e-num e-muted" dateTime={entry.turn.at}>
                {timeClock(entry.turn.at)}
              </time>
            </li>
          )
        }
        return (
          <li key={entry.event.id}>
            <span>{eventLine(entry.event, names, viewerId, session.attempt.practice)}</span>
            <time className="e-num e-muted" dateTime={entry.event.createdAt}>
              {timeClock(entry.event.createdAt)}
            </time>
          </li>
        )
      })}
    </ol>
  )
}

function Traps({ traps }: { traps: LiveSession['traps'] }) {
  if (traps.length === 0) return null
  return (
    <details className="rc-live-traps">
      <summary>
        {text.traps} <span className="e-num e-muted">{traps.length}</span>
      </summary>
      <ul>
        {traps.map((trap) => (
          <li key={trap.label}>
            {trap.label}
            {trap.description ? <small>{trap.description}</small> : null}
          </li>
        ))}
      </ul>
    </details>
  )
}

function useLiveAgents(client: RecruitingClient, sessionId: string, running: boolean): LiveAgent[] {
  const [agents, setAgents] = useState<LiveAgent[]>([])
  useEffect(() => {
    if (!running) return
    let alive = true
    const pull = () =>
      client.getAttemptAgents(sessionId).then(
        (found) => alive && setAgents(found),
        () => undefined,
      )
    void pull()
    const timer = setInterval(() => void pull(), AGENTS_POLL_MS)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [client, sessionId, running])
  return agents
}

export function LiveRoomView({
  session,
  now,
  names,
  viewerId,
  client,
  initialTab = 'requests',
  busy = false,
  notice = '',
  initialAsking = null,
  onMessage,
  onNote,
  onExtend,
  onCut,
  onRelease,
  onEnd,
}: {
  session: LiveSession
  now: Date
  names: Readonly<Record<string, string>>
  viewerId: string
  client: RecruitingClient
  initialTab?: LiveTab
  busy?: boolean
  notice?: string
  initialAsking?: Asking
  onMessage: (text: string) => Promise<boolean>
  onNote: (text: string, atSeconds: number) => Promise<boolean>
  onExtend: (minutes: number) => Promise<boolean>
  onCut: () => Promise<boolean>
  onRelease: () => Promise<boolean>
  onEnd: () => Promise<boolean>
}) {
  const { attempt, readOnly } = session
  const running = attempt.status === 'running'
  const [tab, setTab] = useState<LiveTab>(initialTab)
  const [wide, setWide] = useState(false)
  const [agent, setAgent] = useState(MAIN_AGENT)
  const [browserSeen, setBrowserSeen] = useState(initialTab === 'browser')
  const { turns, internal } = useMemo(() => groupTurns(session.aiCalls), [session.aiCalls])
  const live = useLiveAgents(client, attempt.id, running)
  const cards = agentCards(session, turns, live)
  const several = cards.length > 1
  const shownAgent = cards.find((card) => card.key === agent) ?? cards[0]
  const agentKey = shownAgent?.key ?? MAIN_AGENT
  const agentNameOf = agentNames(session.agents)
  const tag: AgentTag = (key) => (several ? agentLabel(agentNameOf, key) : null)
  const workingId = cards
    .filter((card) => card.status === 'working')
    .flatMap((card) => turns.filter((turn) => turn.agent === card.key).at(-1)?.id ?? [])
  const shown: LiveTab = running || tab === 'events' ? tab : 'requests'
  const noticeRef = useRef<HTMLParagraphElement>(null)
  const wasOpen = useRef(isOpenAttempt(attempt))
  const open = isOpenAttempt(attempt)
  useEffect(() => {
    if (wasOpen.current && !open) noticeRef.current?.focus()
    wasOpen.current = open
  }, [open])
  const origin = globalThis.location?.origin ?? ''
  const terminal = useMemo(
    () => (running ? client.attemptTerminal(attempt.id, origin, agentKey) : null),
    [client, attempt.id, running, origin, agentKey],
  )
  const browser = useMemo(() => client.attemptBrowser(attempt.id, origin), [client, attempt.id, origin])
  const tabs: { id: LiveTab; label: string; count?: number }[] = [
    { id: 'requests', label: text.tabs.requests, count: turns.length },
    { id: 'events', label: text.tabs.events },
    ...(running
      ? [
          { id: 'code' as const, label: text.tabs.code },
          { id: 'changes' as const, label: text.tabs.changes },
          { id: 'browser' as const, label: text.tabs.browser },
        ]
      : []),
  ]
  const pick = (next: LiveTab) => {
    setTab(next)
    if (next === 'browser') setBrowserSeen(true)
  }
  const meta = [attempt.openingTitle, attempt.challengeTitle].filter(Boolean).join(' · ')

  return (
    <>
      <Crumbs
        name={readOnly ? interpolate(text.watching, { name: attempt.candidateName }) : attempt.candidateName}
        plain={readOnly}
      />
      <div className="e-body rc-live">
        <div className="rc-live-head">
          <div className="rc-live-title">
            <h1 className="e-h1">{attempt.candidateName}</h1>
            {meta ? <p className="rc-live-meta">{meta}</p> : null}
            {attempt.practice ? <p className="rc-live-practice-note">{text.practiceHelp}</p> : null}
            {readOnly ? <p className="rc-live-practice-note">{text.readOnly}</p> : null}
            {session.interviewers.length && isOpenAttempt(attempt) ? (
              <div className="rc-live-guests">
                <p>{interpolate(text.interviewers, { names: joinNames(session.interviewers) })}</p>
                <CopyButton
                  size="sm"
                  variant="quiet"
                  value={`${origin}${liveRoomPath(attempt.id)}`}
                  label={text.copyLink}
                  copiedLabel={text.linkCopied}
                  failedLabel={text.linkFailed}
                />
              </div>
            ) : null}
          </div>
          <div className="rc-live-tags">
            {readOnly ? null : (
              <BroughtSetupButton installed={session.setup} sessionId={attempt.id} client={client} />
            )}
            {attempt.practice ? <Chip>{text.practice}</Chip> : null}
            <p className="rc-live-status">
              <StatusDot status={liveStatus(attempt, now)} />
              {running ? (isTimeUp(attempt, now) ? text.timeUp : text.badge) : attemptStatusLabel(attempt)}
            </p>
            {running ? <p className="rc-live-seen">{text.seen}</p> : null}
          </div>
          {readOnly ? null : (
            <LiveControls
              key={attempt.status}
              attempt={attempt}
              busy={busy}
              initialAsking={initialAsking}
              onMessage={onMessage}
              onExtend={onExtend}
              onCut={onCut}
              onRelease={onRelease}
              onEnd={onEnd}
            />
          )}
        </div>
        <Stats session={session} turns={turns} now={now} />
        <p className="rc-live-notice" role="status" tabIndex={-1} data-live-notice ref={noticeRef}>
          {notice}
        </p>
        <div className={wide ? 'rc-live-grid is-wide' : 'rc-live-grid'}>
          <div className="rc-live-main">
            {several ? <AgentCards cards={cards} value={agentKey} onChange={setAgent} /> : null}
            {!running ? (
              <div className="rc-live-pane-empty">
                <EmptyState icon={TerminalWindow} title={text.closed.title} text={text.closed.text} />
              </div>
            ) : shownAgent?.status === 'closed' ? (
              <div className="rc-live-pane-empty">
                <EmptyState icon={TerminalWindow} title={shownAgent.name} text={text.agents.closed} />
              </div>
            ) : terminal ? (
              <LiveTerminal key={agentKey} source={terminal} name={shownAgent?.name ?? text.agents.main} />
            ) : null}
            {running && !readOnly ? (
              <NoteBox attempt={attempt} now={now} busy={busy} onNote={onNote} />
            ) : null}
          </div>
          <aside className="rc-live-side" aria-label={text.tabsLabel}>
            <div className="rc-live-tabs">
              <FilterTabs label={text.tabsLabel} tabs={tabs} value={shown} onChange={pick} />
              <Button
                size="sm"
                variant="quiet"
                className="rc-live-widen"
                aria-pressed={wide}
                aria-label={wide ? text.narrow : text.widen}
                title={wide ? text.narrow : text.widen}
                onClick={() => setWide(!wide)}
              >
                {wide ? <ArrowsInLineHorizontal /> : <ArrowsOutLineHorizontal />}
              </Button>
            </div>
            {shown === 'requests' || shown === 'events' ? (
              <>
                <div className="rc-live-scroll">
                  {shown === 'events' ? (
                    <Timeline session={session} turns={turns} tag={tag} names={names} viewerId={viewerId} />
                  ) : session.aiCalls.length ? (
                    <TurnList
                      turns={turns}
                      internal={internal}
                      startedAt={attempt.startedAt}
                      tag={tag}
                      workingId={workingId}
                    />
                  ) : (
                    <p className="rc-live-pane-note e-muted">{text.requests.empty}</p>
                  )}
                </div>
                {readOnly ? null : <Traps traps={session.traps} />}
              </>
            ) : null}
            {shown === 'code' ? (
              <LiveFiles
                client={client}
                sessionId={attempt.id}
                focus={openFile(session.events)}
                wide={wide}
              />
            ) : null}
            {shown === 'changes' ? (
              <ChangesPane
                client={client}
                sessionId={attempt.id}
                practice={attempt.practice}
                scopes={cards
                  .filter((card) => card.status !== 'closed')
                  .map((card) => ({
                    id: card.key,
                    label: card.key === MAIN_AGENT ? text.changes.project : card.name,
                  }))}
              />
            ) : null}
            {running && browserSeen ? (
              <div className="rc-live-pane" hidden={shown !== 'browser'}>
                <LiveBrowserPane source={browser} />
              </div>
            ) : null}
          </aside>
        </div>
      </div>
    </>
  )
}

const roomCrumbs = [
  { key: 'assessments', width: 52 },
  { key: 'challenges', width: 120 },
  { key: 'name', width: 96 },
] as const

export function LiveRoomLoading() {
  return (
    <>
      <LoadingTop crumbs={roomCrumbs} />
      <div className="e-body rc-live" role="status" aria-busy="true">
        <span className="e-visually-hidden">{messages.loading}</span>
        <div className="rc-live-head" aria-hidden="true">
          <i className="sk-bone rc-bone-live-title" />
          <i className="sk-bone rc-bone-live-status" />
          <span className="rc-live-actions rc-live-controls">
            <i className="sk-bone rc-bone-live-action" />
            <i className="sk-bone rc-bone-live-action" />
            <i className="sk-bone rc-bone-live-action" />
          </span>
        </div>
        <div className="rc-live-stats" aria-hidden="true">
          <i className="sk-bone rc-bone-live-stat" />
          <i className="sk-bone rc-bone-live-stat" />
          <i className="sk-bone rc-bone-live-stat" />
          <i className="sk-bone rc-bone-live-stat" />
          <i className="sk-bone rc-bone-live-stat" />
        </div>
        <div className="rc-live-grid" aria-hidden="true">
          <div className="rc-live-main">
            <i className="sk-bone rc-bone-live-term" />
            <i className="sk-bone rc-bone-live-note" />
          </div>
          <div className="rc-live-side">
            <div className="rc-live-tabs">
              <i className="sk-bone rc-bone-live-tabs" />
            </div>
            <i className="sk-bone rc-bone-live-line" />
            <i className="sk-bone rc-bone-live-line" />
          </div>
        </div>
      </div>
    </>
  )
}

function Blocked({ kind }: { kind: 'notFound' | 'forbidden' }) {
  const team = followsHiring(useSession())
  return (
    <>
      <Crumbs name={text.title} plain={!team} />
      <div className="e-body">
        <EmptyState
          icon={kind === 'forbidden' ? LockKey : MagnifyingGlass}
          title={text[kind].title}
          text={text[kind].text}
          action={team ? <ButtonLink to={codingPath}>{text.backToList}</ButtonLink> : undefined}
        />
      </div>
    </>
  )
}

export function LiveRoomPage() {
  const { sessionId = '' } = useParams()
  const { client } = useRecruiting()
  const session = useSession()
  const load = useCallback(() => client.getLiveSession(sessionId), [client, sessionId])
  const { state, reload, replace } = useLoader(load)
  const [names, setNames] = useState<Record<string, string>>({})
  const [now, setNow] = useState(() => new Date())
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const ready = state.status === 'ready' ? state.data : null
  const name = ready?.attempt.candidateName ?? null
  const open = ready ? isOpenAttempt(ready.attempt) : false

  useEffect(() => {
    document.title = pageTitle(name ? `${text.title} · ${name}` : text.title)
  }, [name])

  useEffect(() => {
    let alive = true
    client.personNames().then(
      (found) => alive && setNames(found),
      () => undefined,
    )
    return () => {
      alive = false
    }
  }, [client])

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), CLOCK_MS)
    return () => clearInterval(timer)
  }, [])

  useEffect(() => {
    if (!open) return
    let alive = true
    const timer = setInterval(() => {
      client.getLiveSession(sessionId).then(
        (fresh) => alive && replace(fresh),
        () => undefined,
      )
    }, SESSION_POLL_MS)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [client, sessionId, open, replace])

  if (state.status === 'loading') return <LiveRoomLoading />
  if (state.status === 'error') {
    if (state.error instanceof ApiError && state.error.status === 404) return <Blocked kind="notFound" />
    if (state.error instanceof ApiError && state.error.status === 403) return <Blocked kind="forbidden" />
    return (
      <>
        <Crumbs name={text.title} />
        <LoadError onRetry={reload} />
      </>
    )
  }

  const current = state.data
  const act = async (run: () => Promise<unknown>, done: string): Promise<boolean> => {
    setBusy(true)
    setNotice('')
    try {
      await run()
      replace(await client.getLiveSession(sessionId))
      setNotice(done)
      return true
    } catch (error) {
      setNotice(actionFailure(error))
      return false
    } finally {
      setBusy(false)
    }
  }

  return (
    <LiveRoomView
      session={current}
      now={now}
      names={names}
      viewerId={session.person.id}
      client={client}
      busy={busy}
      notice={notice}
      onMessage={(value) => act(() => client.sendAttemptMessage(sessionId, value), text.message.done)}
      onNote={(value, atSeconds) =>
        act(() => client.addAttemptNote(sessionId, value, atSeconds), text.note.done)
      }
      onExtend={(minutes) =>
        act(() => client.extendAttempt(sessionId, minutes), interpolate(text.done.extend, { minutes }))
      }
      onCut={() => act(() => client.cutAttemptAi(sessionId), text.done.cut)}
      onRelease={() => act(() => client.releaseAttemptBrowser(sessionId), text.done.release)}
      onEnd={() =>
        act(
          () => client.endAttempt(sessionId),
          current.attempt.practice ? text.done.endPractice : text.done.end,
        )
      }
    />
  )
}
