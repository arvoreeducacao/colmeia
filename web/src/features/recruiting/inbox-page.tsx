import { ArrowLeft, ChatsCircle, SidebarSimple } from '@phosphor-icons/react'
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Link, useSearchParams } from 'react-router'
import { interpolate, plural } from '../../i18n/format.js'
import { useSession } from '../../session/session-context.js'
import { PageHeader } from '../../shell/page-header.js'
import { Avatar } from '../../ui/avatar.js'
import { Button } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { HelpTip } from '../../ui/help-tip.js'
import { ListEmpty } from '../../ui/list-empty.js'
import { SearchField } from '../../ui/search-field.js'
import { Sheet } from '../../ui/sheet.js'
import { Bone } from '../../ui/skeleton.js'
import { type Status, StatusDot } from '../../ui/status-dot.js'
import { Tabs, TabsList, TabsTrigger } from '../../ui/tabs.js'
import type { Application, ConversationHold, ConversationRow, Conversations } from './api/schemas.js'
import { writeFailure } from './application-page.js'
import { ConversationPanel, conversationChannel, replyActionsFor, whoTalks } from './conversation-panel.js'
import { formatClockOrDay, formatWaited } from './format.js'
import { messages } from './messages.js'
import { firstName } from './opening-page.js'
import { AgentMark, LoadError, useRecruiting } from './recruiting-context.js'
import { useLoader } from './use-loader.js'

const text = messages.inbox

export const inboxPath = '/conversations'

export type InboxTab = 'mine' | 'agent' | 'all'

const tabs: InboxTab[] = ['mine', 'agent', 'all']

const fold = (value: string) =>
  value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()

export function needsApproval(row: ConversationRow): boolean {
  return row.hold === null && row.replyWaiting
}

export function inTab(row: ConversationRow, tab: InboxTab, viewerId: string): boolean {
  if (tab === 'mine') return row.hold?.by.id === viewerId || needsApproval(row)
  if (tab === 'agent') return row.hold === null && !row.replyWaiting
  return true
}

export function filterConversations(
  rows: readonly ConversationRow[],
  tab: InboxTab,
  viewerId: string,
  query: string,
): ConversationRow[] {
  const needle = fold(query.trim())
  const found = rows.filter(
    (row) =>
      inTab(row, tab, viewerId) &&
      (!needle || fold([row.candidateName, row.openingTitle, row.last.body].join(' ')).includes(needle)),
  )
  return tab === 'mine' ? found.sort(longestWaitFirst) : found
}

function longestWaitFirst(a: ConversationRow, b: ConversationRow): number {
  if (a.waitingSince && b.waitingSince) return a.waitingSince.localeCompare(b.waitingSince)
  return Number(b.waitingSince !== null) - Number(a.waitingSince !== null)
}

export function waitingOnViewer(rows: readonly ConversationRow[], viewerId: string): number {
  return rows.filter((row) => needsApproval(row) || (row.hold?.by.id === viewerId && row.unanswered > 0))
    .length
}

export function rowState(
  row: ConversationRow,
  viewerId: string,
  now: Date,
): { status: Status; label: string } {
  const waiting = (label: string) => ({
    status: waitedTooLong(row, now) ? ('risk' as const) : ('warn' as const),
    label: row.waitingSince ? `${label} ${formatWaited(row.waitingSince, now)}`.trim() : label,
  })
  if (needsApproval(row)) return waiting(text.state.reply)
  if (!row.hold) return { status: 'agent', label: text.state.agent }
  const unanswered = row.unanswered > 0
  if (row.hold.by.id === viewerId) {
    return unanswered ? waiting(text.state.mineWaiting) : { status: 'person', label: text.state.mine }
  }
  const person = firstName(row.hold.by.name) || messages.application.talk.someone
  return unanswered
    ? waiting(interpolate(text.state.otherWaiting, { person }))
    : { status: 'person', label: interpolate(text.state.other, { person }) }
}

const longWait = 24 * 60 * 60 * 1000

function waitedTooLong(row: ConversationRow, now: Date): boolean {
  return row.waitingSince !== null && now.getTime() - Date.parse(row.waitingSince) >= longWait
}

export function preview(row: ConversationRow, viewerId: string): string {
  if (!row.last.body && needsApproval(row)) return text.firstMessage
  if (row.last.direction === 'inbound') return row.last.body
  if (!row.last.by) return `${text.prefix.agent}${row.last.body}`
  if (row.last.by.id === viewerId) return `${text.prefix.mine}${row.last.body}`
  return `${interpolate(text.prefix.other, { person: firstName(row.last.by.name) })}${row.last.body}`
}

export function contextLine(row: ConversationRow): string {
  return interpolate(row.status === 'hired' ? text.context.admission : text.context.opening, {
    title: row.openingTitle,
  })
}

function ConversationItem({
  row,
  viewerId,
  selected,
  now,
}: {
  row: ConversationRow
  viewerId: string
  selected: boolean
  now: Date
}) {
  const state = rowState(row, viewerId, now)
  const mine = row.hold?.by.id === viewerId
  return (
    <li>
      <Link
        to={`${inboxPath}?c=${row.applicationId}`}
        className={`ib-row${selected ? ' selected' : ''}`}
        aria-current={selected ? 'true' : undefined}
      >
        <Avatar name={row.candidateName} />
        <span className="ib-row-main">
          <span className="ib-row-top">
            <span className="ib-row-name">{row.candidateName}</span>
            <time className="ib-row-time" dateTime={row.last.at}>
              {formatClockOrDay(row.last.at, now)}
            </time>
          </span>
          <span className="ib-row-context">{contextLine(row)}</span>
          <span className="ib-row-preview">
            <span className="ib-row-text">{preview(row, viewerId)}</span>
            {mine && row.unanswered > 0 ? (
              <span
                className="ib-row-badge e-num"
                role="img"
                aria-label={plural(row.unanswered, text.unanswered)}
              >
                {row.unanswered}
              </span>
            ) : null}
          </span>
          <span className="ib-row-state">
            {state.status === 'agent' ? <AgentMark /> : <StatusDot status={state.status} />}
            {state.label}
          </span>
        </span>
      </Link>
    </li>
  )
}

export function splitSteps<T extends { status: string }>(steps: readonly T[]): { main: T[]; skipped: T[] } {
  return {
    main: steps.filter((step) => step.status !== 'skipped'),
    skipped: steps.filter((step) => step.status === 'skipped'),
  }
}

function ContextBody({ row, application }: { row: ConversationRow; application: Application | null }) {
  const current = application?.steps.find((step) => step.status === 'current')
  if (!row.admission) {
    return (
      <>
        <p className="ib-context-title">{row.openingTitle}</p>
        {current ? (
          <dl className="ib-facts">
            <dt className="e-muted">{text.panel.stage}</dt>
            <dd>{current.name}</dd>
          </dl>
        ) : null}
        <Link className="ib-context-link" to={`/openings/${row.openingId}/applications/${row.applicationId}`}>
          {text.panel.openApplication}
        </Link>
      </>
    )
  }
  const { main, skipped } = splitSteps(row.admission.steps)
  return (
    <>
      <p className="ib-context-title">{row.openingTitle}</p>
      <ol className="ib-steps" aria-label={text.panel.steps}>
        {main.map((step) => (
          <li key={step.key} className="ib-step">
            <StatusDot status={stepDot(step.status)} />
            <span className="ib-step-name">{step.name}</span>
            <span className="ib-step-status">{stepLabel(step.status)}</span>
          </li>
        ))}
      </ol>
      {skipped.length > 0 ? (
        <div className="ib-skipped">
          <p className="ib-skipped-title">{plural(skipped.length, text.panel.skipped)}</p>
          <ul className="ib-skipped-list">
            {skipped.map((step) => (
              <li key={step.key}>{step.name}</li>
            ))}
          </ul>
        </div>
      ) : null}
      <Link className="ib-context-link" to={`/admissions/${row.admission.requestId}`}>
        {text.panel.openAdmission}
      </Link>
    </>
  )
}

function panelTitle(row: ConversationRow): string {
  return row.admission ? text.panel.admission : text.panel.opening
}

function ContextPanel({ row, application }: { row: ConversationRow; application: Application | null }) {
  return (
    <aside className="ib-context" aria-label={panelTitle(row)}>
      <p className="ib-context-eyebrow">{panelTitle(row)}</p>
      <ContextBody row={row} application={application} />
    </aside>
  )
}

function stepCount(row: ConversationRow): { done: string; total: string } | null {
  if (!row.admission) return null
  const { main } = splitSteps(row.admission.steps)
  return { done: String(main.filter((step) => step.status === 'done').length), total: String(main.length) }
}

export function panelSummary(row: ConversationRow): string {
  const count = stepCount(row)
  return count ? interpolate(text.panel.progress, count) : text.panel.opening
}

export function panelShort(row: ConversationRow): string {
  const count = stepCount(row)
  return count ? interpolate(text.panel.short, count) : text.panel.opening
}

export function panelName(row: ConversationRow): string {
  return stepCount(row) ? `${panelShort(row)} · ${panelSummary(row)}` : panelSummary(row)
}

const panelKey = 'colmeia.inbox.panel'
const widePanel = '(min-width: 1400px)'

function matches(query: string): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.(query).matches === true
}

function useMatches(query: string): boolean {
  const [value, setValue] = useState(() => matches(query))
  useEffect(() => {
    const list = window.matchMedia?.(query)
    if (!list) return
    const update = () => setValue(list.matches)
    update()
    list.addEventListener('change', update)
    return () => list.removeEventListener('change', update)
  }, [query])
  return value
}

function readPanel(): boolean {
  try {
    return globalThis.localStorage?.getItem(panelKey) !== 'closed'
  } catch {
    return true
  }
}

function writePanel(open: boolean) {
  try {
    globalThis.localStorage?.setItem(panelKey, open ? 'open' : 'closed')
  } catch {}
}

function ConversationHead({
  row,
  viewerId,
  panelOpen,
  onPanel,
  hold,
}: {
  row: ConversationRow
  viewerId: string
  panelOpen: boolean
  onPanel: () => void
  hold: { mine: boolean; busy: boolean; onTakeOver: () => void; onHandBack: () => void } | null
}) {
  const name = firstName(row.candidateName)
  const state = rowState(row, viewerId, new Date())
  const agentHelp = row.status === 'hired' ? text.admissionHelp : messages.application.talk.agentHint
  const help = interpolate(
    row.hold ? messages.application.talk.heldHint : needsApproval(row) ? text.replyHelp : agentHelp,
    { name },
  )
  return (
    <header className="ib-head">
      <Link className="ib-head-back" to={inboxPath} aria-label={text.back}>
        <ArrowLeft aria-hidden="true" />
      </Link>
      <Avatar name={row.candidateName} />
      <div className="ib-head-text">
        <h2 className="ib-head-name">{row.candidateName}</h2>
        <p className="ib-head-context">
          <span className="ib-head-state">
            {needsApproval(row) ? <StatusDot status={state.status} /> : row.hold ? null : <AgentMark />}
            {state.label}
            <HelpTip label={interpolate(text.talkHelp, { name })} text={help} side="below" />
          </span>
          <span className="ib-head-where">{contextLine(row)}</span>
        </p>
      </div>
      <Button
        variant="tertiary"
        size="sm"
        className="ib-panel-toggle"
        aria-expanded={panelOpen}
        aria-label={panelName(row)}
        onClick={onPanel}
      >
        <SidebarSimple aria-hidden="true" />
        <span aria-hidden="true">{panelShort(row)}</span>
      </Button>
      {hold ? (
        <Button
          size="sm"
          className="ib-hold e-busy"
          aria-busy={hold.busy}
          aria-disabled={hold.busy}
          aria-label={hold.mine ? messages.application.talk.handBack : messages.application.talk.takeOver}
          onClick={() => {
            if (hold.busy) return
            if (hold.mine) hold.onHandBack()
            else hold.onTakeOver()
          }}
        >
          <span className="ib-hold-label" aria-hidden="true">
            {hold.mine ? messages.application.talk.handBack : messages.application.talk.takeOver}
          </span>
          <span className="ib-hold-short" aria-hidden="true">
            {hold.mine ? text.handBackShort : text.takeOverShort}
          </span>
        </Button>
      ) : null}
    </header>
  )
}

const bubbleBones = [
  { key: 'a', end: false, height: 64 },
  { key: 'b', end: true, height: 112 },
  { key: 'c', end: false, height: 44 },
  { key: 'd', end: true, height: 84 },
] as const

function ThreadBones() {
  return (
    <div className="ib-thread-bones sk" role="status" aria-busy="true" aria-label={messages.loading}>
      <div className="ib-bones-log">
        {bubbleBones.map((bubble) => (
          <i
            key={bubble.key}
            className={`ib-bones-bubble${bubble.end ? ' end' : ''}`}
            style={{ height: `${bubble.height}px` }}
          />
        ))}
      </div>
    </div>
  )
}

const stepStatusLabels: Record<string, string> = text.stepStatus

function stepLabel(status: string): string {
  return stepStatusLabels[status] ?? status
}

function stepDot(status: string): Status {
  if (status === 'done') return 'ok'
  if (status === 'failed') return 'risk'
  if (status === 'pending' || status === 'skipped') return 'idle'
  return 'warn'
}

export type PendingHold = { hold: ConversationHold; until: number }

export function keptPending(pending: PendingHold | null, listSeq: number): PendingHold | null {
  return pending && listSeq < pending.until ? pending : null
}

export type HoldChange = { ok: true; application: Application; hold: ConversationHold } | { ok: false }

export async function holdChange(
  send: () => Promise<ConversationHold>,
  fetchApplication: () => Promise<Application>,
): Promise<HoldChange> {
  try {
    const hold = await send()
    return { ok: true, application: await fetchApplication(), hold }
  } catch {
    return { ok: false }
  }
}

export function shownHold(row: ConversationRow, pending: PendingHold | null): ConversationHold {
  if (pending) return pending.hold
  return { id: row.applicationId, takenOverBy: row.hold?.by.id ?? null, takenOverAt: row.hold?.at ?? null }
}

export function liveRow(
  row: ConversationRow,
  hold: ConversationHold,
  viewer: { id: string; name: string },
): ConversationRow {
  if (!hold.takenOverBy) return { ...row, hold: null }
  if (hold.takenOverBy === row.hold?.by.id) return row
  if (hold.takenOverBy === viewer.id) {
    return { ...row, hold: { by: { id: viewer.id, name: viewer.name }, at: hold.takenOverAt } }
  }
  return row
}

function ConversationView({
  row,
  viewer,
  canHold,
  onChanged,
  listSeq,
}: {
  row: ConversationRow
  viewer: { id: string; name: string }
  canHold: boolean
  onChanged: () => number | undefined
  listSeq: number
}) {
  const { client } = useRecruiting()
  const load = useCallback(() => client.getApplication(row.applicationId), [client, row.applicationId])
  const { state, reload, replace } = useLoader(load)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [changed, setChanged] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [pending, setPending] = useState<PendingHold | null>(null)
  const kept = keptPending(pending, listSeq)
  useEffect(() => {
    if (pending && !kept) setPending(null)
  }, [pending, kept])
  const hold = shownHold(row, kept)
  const live = liveRow(row, hold, viewer)
  const wide = useMatches(widePanel)
  const [docked, setDocked] = useState(readPanel)
  const [sheet, setSheet] = useState(false)
  const panelOpen = wide ? docked : sheet
  const togglePanel = () => {
    if (!wide) {
      setSheet((open) => !open)
      return
    }
    setDocked((open) => {
      writePanel(!open)
      return !open
    })
  }
  const application = state.status === 'ready' ? state.data : null

  const changeHold = (send: () => Promise<ConversationHold>) => {
    if (busy) return
    setBusy(true)
    setFailed(false)
    setNote(null)
    holdChange(send, () => client.getApplication(row.applicationId)).then((result) => {
      setBusy(false)
      if (!result.ok) {
        setFailed(true)
        return
      }
      replace(result.application)
      setChanged(true)
      setPending({ hold: result.hold, until: onChanged() ?? listSeq + 1 })
    })
  }
  const refetch = useCallback(() => {
    client.getApplication(row.applicationId).then(replace, () => {})
  }, [client, row.applicationId, replace])
  const version = `${row.last.at}|${row.replyWaiting}|${row.unanswered}`
  const seen = useRef(version)
  useEffect(() => {
    if (seen.current === version) return
    seen.current = version
    refetch()
  }, [version, refetch])
  const replyActions = canHold
    ? replyActionsFor(
        {
          approve: (draftId, body) => client.approveReply(row.applicationId, draftId, body),
          discard: (draftId) => client.discardReply(row.applicationId, draftId),
        },
        (next) => {
          setNote(next)
          refetch()
          onChanged()
        },
      )
    : undefined
  const write = async (body: string): Promise<string | null> => {
    if (!application) return null
    try {
      await client.writeToCandidate(application.id, body)
    } catch (error) {
      return writeFailure(
        error,
        conversationChannel(application.evidence.messages),
        firstName(application.candidate.name),
      )
    }
    onChanged()
    return null
  }

  return (
    <div className={`ib-conversation${wide && docked ? ' docked' : ''}`}>
      <div className="ib-main">
        <ConversationHead
          row={live}
          viewerId={viewer.id}
          panelOpen={panelOpen}
          onPanel={togglePanel}
          hold={
            canHold
              ? {
                  mine: live.hold?.by.id === viewer.id,
                  busy,
                  onTakeOver: () => changeHold(() => client.takeOverConversation(row.applicationId)),
                  onHandBack: () => changeHold(() => client.handBackConversation(row.applicationId)),
                }
              : null
          }
        />
        <span className="e-visually-hidden" role="status">
          {changed ? rowState(live, viewer.id, new Date()).label : ''}
        </span>
        {failed ? (
          <p className="rc-error ib-hold-error" role="alert">
            {messages.actionFailed}
          </p>
        ) : null}
        <div className="ib-thread">
          {state.status === 'loading' ? (
            <ThreadBones />
          ) : state.status === 'error' ? (
            <LoadError onRetry={reload} />
          ) : (
            <ConversationPanel
              candidateName={state.data.candidate.name}
              talk={whoTalks(hold, viewer, state.data.evidence.messages)}
              canHold={canHold}
              channel={conversationChannel(state.data.evidence.messages)}
              history={state.data.evidence.messages}
              now={new Date()}
              busy={busy}
              failed={false}
              head={false}
              onTakeOver={() => changeHold(() => client.takeOverConversation(row.applicationId))}
              onHandBack={() => changeHold(() => client.handBackConversation(row.applicationId))}
              onWrite={write}
              reply={state.data.waitingReply}
              replyActions={replyActions}
              note={note}
            />
          )}
        </div>
      </div>
      {wide && docked ? <ContextPanel row={row} application={application} /> : null}
      {!wide ? (
        <Sheet open={sheet} title={panelTitle(row)} onClose={() => setSheet(false)} className="ib-sheet">
          <div className="ib-sheet-body">
            <ContextBody row={row} application={application} />
          </div>
        </Sheet>
      ) : null}
    </div>
  )
}

function ListBones() {
  return (
    <div className="ib-list-bones sk" role="status" aria-busy="true" aria-label={messages.loading}>
      {['a', 'b', 'c'].map((key, index) => (
        <div key={key} className="ib-bones-row">
          <Bone round />
          <span className="ib-bones-lines">
            <Bone width={index % 2 ? '52%' : '64%'} height={12} />
            <Bone width="80%" height={10} />
            <Bone width={index % 2 ? '70%' : '86%'} height={10} />
          </span>
        </div>
      ))}
    </div>
  )
}

type TabCounts = Record<InboxTab, number>

function ListHead({
  tab,
  onTab,
  counts,
  query,
  onQuery,
}: {
  tab: InboxTab | null
  onTab: (tab: InboxTab) => void
  counts: TabCounts | null
  query: string
  onQuery: (query: string) => void
}) {
  return (
    <>
      <Tabs value={tab ?? ''} onValueChange={(value) => onTab(value as InboxTab)}>
        <TabsList className="ib-tabs">
          {tabs.map((which) => (
            <TabsTrigger
              key={which}
              value={which}
              count={which === 'all' || !counts ? undefined : counts[which]}
            >
              {text.tabs[which]}
              {which !== 'all' && !counts ? (
                <Bone className="ib-tab-count-bone" width="10px" height={12} />
              ) : null}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      <SearchField className="ib-search" label={text.search} value={query} onChange={onQuery} />
    </>
  )
}

function ContextBones() {
  return (
    <aside className="ib-context ib-context-bones sk" aria-hidden="true">
      <Bone width="64px" height={10} />
      <Bone width="70%" height={14} />
      {['a', 'b', 'c', 'd'].map((key) => (
        <span key={key} className="ib-bones-step">
          <Bone width="60%" height={10} />
        </span>
      ))}
    </aside>
  )
}

function PickState({ counts }: { counts: string | null }) {
  return (
    <div className="ib-pick">
      <EmptyState
        icon={ChatsCircle}
        title={text.pick}
        text={text.pickHint}
        action={
          counts === null ? (
            <Bone className="ib-pick-counts-bone" width="160px" height={12} />
          ) : counts ? (
            <p className="ib-pick-counts">{counts}</p>
          ) : null
        }
      />
    </div>
  )
}

function pickCounts(data: Conversations): string {
  const waiting = waitingOnViewer(data.conversations, data.viewerId)
  const agent = filterConversations(data.conversations, 'agent', data.viewerId, '').length
  return [plural(waiting, text.pickCounts.waiting), plural(agent, text.pickCounts.agent)]
    .filter(Boolean)
    .join(' · ')
}

type ListControls = {
  tab: InboxTab | null
  onTab: (tab: InboxTab) => void
  query: string
  onQuery: (query: string) => void
}

function InboxLoading({
  conversation,
  canHold,
  controls,
}: {
  conversation: boolean
  canHold: boolean
  controls: ListControls
}) {
  const wide = useMatches(widePanel)
  const docked = wide && readPanel()
  return (
    <div className={`ib${conversation ? ' open' : ''}`} aria-busy="true">
      <section className="ib-list" aria-label={text.list}>
        <ListHead {...controls} counts={null} />
        <ListBones />
      </section>
      {conversation ? (
        <div className="ib-open ib-open-bones">
          <div className={`ib-conversation${docked ? ' docked' : ''}`}>
            <div className="ib-main">
              <div className="ib-head ib-head-bones sk" aria-hidden="true">
                <span className="ib-head-back ib-head-back-bone" />
                <Bone round />
                <span className="ib-bones-lines">
                  <Bone width="180px" height={14} />
                  <Bone width="240px" height={10} />
                </span>
                <span className="ib-bones-toggle" />
                {canHold ? <span className="ib-bones-button" /> : null}
              </div>
              <div className="ib-thread">
                <ThreadBones />
              </div>
            </div>
            {docked ? <ContextBones /> : null}
          </div>
        </div>
      ) : (
        <PickState counts={null} />
      )}
    </div>
  )
}

export function InboxView({
  data,
  viewer,
  canHold,
  selectedId,
  onChanged,
  listSeq = 0,
  now,
  controls,
}: {
  data: Conversations
  viewer: { id: string; name: string }
  canHold: boolean
  selectedId: string | null
  onChanged: () => number | undefined
  listSeq?: number
  now: Date
  controls?: ListControls
}) {
  const [ownTab, setOwnTab] = useState<InboxTab | null>(null)
  const [ownQuery, setOwnQuery] = useState('')
  const chosenTab = controls ? controls.tab : ownTab
  const query = controls ? controls.query : ownQuery
  const onTab = controls ? controls.onTab : setOwnTab
  const onQuery = controls ? controls.onQuery : setOwnQuery
  const tab: InboxTab =
    chosenTab ?? (data.conversations.some((row) => inTab(row, 'mine', data.viewerId)) ? 'mine' : 'all')
  const rows = filterConversations(data.conversations, tab, data.viewerId, query)
  const selected = data.conversations.find((row) => row.applicationId === selectedId) ?? null
  const count = (which: InboxTab) => filterConversations(data.conversations, which, data.viewerId, '').length
  const counts: TabCounts = { mine: count('mine'), agent: count('agent'), all: count('all') }

  if (data.conversations.length === 0) {
    return (
      <div className="e-body">
        <EmptyState icon={ChatsCircle} title={text.empty.all} text={text.empty.hint} />
      </div>
    )
  }

  return (
    <div className={`ib${selected ? ' open' : ''}`}>
      <section className="ib-list" aria-label={text.list}>
        <ListHead tab={tab} onTab={onTab} counts={counts} query={query} onQuery={onQuery} />
        {rows.length > 0 ? (
          <ul className="ib-rows">
            {rows.map((row) => (
              <ConversationItem
                key={row.applicationId}
                row={row}
                viewerId={data.viewerId}
                selected={row.applicationId === selected?.applicationId}
                now={now}
              />
            ))}
          </ul>
        ) : (
          <ListEmpty
            title={query.trim() ? interpolate(text.empty.search, { query: query.trim() }) : text.empty[tab]}
            clears="search"
            onClear={query.trim() ? () => onQuery('') : undefined}
          />
        )}
      </section>
      {selected ? (
        <div className="ib-open">
          <ConversationView
            key={selected.applicationId}
            row={selected}
            viewer={viewer}
            canHold={canHold}
            onChanged={onChanged}
            listSeq={listSeq}
          />
        </div>
      ) : (
        <PickState counts={pickCounts(data)} />
      )}
    </div>
  )
}

export function InboxPage() {
  const { client } = useRecruiting()
  const session = useSession()
  const [params] = useSearchParams()
  const canHold = session.roles.includes('people_team') || session.roles.includes('admin')
  const [tab, setTab] = useState<InboxTab | null>(null)
  const [query, setQuery] = useState('')
  const controls: ListControls = { tab, onTab: setTab, query, onQuery: setQuery }
  const load = useCallback(() => client.listConversations(), [client])
  const { state, reload, replace } = useLoader(load)
  const asked = useRef(0)
  const applied = useRef(0)
  const [listSeq, setListSeq] = useState(0)
  const refresh = useCallback(() => {
    asked.current += 1
    const seq = asked.current
    client.listConversations().then(
      (data) => {
        if (seq < applied.current) return
        applied.current = seq
        replace(data)
        setListSeq(seq)
      },
      () => {},
    )
    return seq
  }, [client, replace])

  useEffect(() => {
    if (state.status !== 'ready') return
    waitingBadge.publish(waitingOnViewer(state.data.conversations, state.data.viewerId))
  }, [state])

  useEffect(() => {
    const timer = window.setInterval(refresh, 30_000)
    return () => window.clearInterval(timer)
  }, [refresh])

  return (
    <>
      <PageHeader title={text.title} />
      {state.status === 'loading' ? (
        <InboxLoading conversation={Boolean(params.get('c'))} canHold={canHold} controls={controls} />
      ) : state.status === 'error' ? (
        <LoadError onRetry={reload} />
      ) : (
        <InboxView
          data={state.data}
          viewer={{ id: session.person.id, name: session.person.name }}
          canHold={canHold}
          selectedId={params.get('c')}
          onChanged={refresh}
          listSeq={listSeq}
          now={new Date()}
          controls={controls}
        />
      )}
    </>
  )
}

let latestWaiting: number | null = null
const waitingListeners = new Set<() => void>()

export const waitingBadge = {
  publish(count: number) {
    if (latestWaiting === count) return
    latestWaiting = count
    for (const listener of waitingListeners) listener()
  },
  subscribe(listener: () => void) {
    waitingListeners.add(listener)
    return () => {
      waitingListeners.delete(listener)
    }
  },
  read: () => latestWaiting,
}

export function useWaitingConversationsBadge(): number | undefined {
  const { client } = useRecruiting()
  const session = useSession()
  const load = useCallback(() => client.listConversations({ summary: true }), [client])
  const { state } = useLoader(load)
  const latest = useSyncExternalStore(waitingBadge.subscribe, waitingBadge.read, waitingBadge.read)
  const loaded = state.status === 'ready' ? waitingOnViewer(state.data.conversations, session.person.id) : 0
  const waiting = latest ?? loaded
  return waiting > 0 ? waiting : undefined
}
