import { PaperPlaneRight, UsersThree } from '@phosphor-icons/react'
import { type FormEvent, type KeyboardEvent, useEffect, useId, useRef, useState } from 'react'
import { ApiError } from '../../api/fetch-json.js'
import { interpolate, plural } from '../../i18n/format.js'
import { AiMark } from '../../ui/ai.js'
import { useAutoGrow } from '../../ui/auto-grow.js'
import { Avatar } from '../../ui/avatar.js'
import { Button } from '../../ui/button.js'
import { Textarea } from '../../ui/input.js'
import { StatusDot } from '../../ui/status-dot.js'
import type { Application, ConversationHold } from './api/schemas.js'
import { AskAgent } from './ask-agent.js'
import { formatClockOrDay, formatRelativeTime } from './format.js'
import { MessageText } from './message-text.js'
import { messages } from './messages.js'
import { firstName } from './opening-page.js'
import { AgentMark } from './recruiting-context.js'

const text = messages.application.talk

type Message = Application['evidence']['messages'][number]

export type Talk =
  | { by: 'agent' }
  | { by: 'viewer'; name: string; since: string | null }
  | { by: 'other'; name: string | null; since: string | null }

const nameWindowMs = 2 * 60_000

const app = messages.application

export function messageAuthor(message: Message, candidateName: string): string {
  if (message.from === 'candidate') return firstName(candidateName)
  if (message.from === 'agent') {
    return message.onBehalfOf ? interpolate(app.agentFor, { person: firstName(message.onBehalfOf) }) : app.ai
  }
  return message.onBehalfOf ? firstName(message.onBehalfOf) : app.peopleTeam
}

type Scroll = { scrollHeight: number; scrollTop: number; clientHeight: number }

const endSlackPx = 24

export function isAtEnd(node: Scroll): boolean {
  return node.scrollHeight - node.scrollTop - node.clientHeight <= endSlackPx
}

export function nextUnseen(atEnd: boolean, unseen: number, added: number): number {
  return atEnd ? 0 : unseen + Math.max(added, 0)
}

const groupGapMs = 30 * 60_000

export type MessageGroup = {
  key: string
  from: Message['from']
  channel: Message['channel']
  author: string
  at: string
  items: Message[]
}

export function groupMessages(items: readonly Message[], candidateName: string): MessageGroup[] {
  const groups: MessageGroup[] = []
  for (const message of items) {
    const last = groups.at(-1)
    const previous = last?.items.at(-1)
    const joins =
      last &&
      previous &&
      last.from === message.from &&
      last.channel === message.channel &&
      previous.onBehalfOf === message.onBehalfOf &&
      Date.parse(message.at) - Date.parse(previous.at) <= groupGapMs
    if (joins) last.items.push(message)
    else
      groups.push({
        key: message.id,
        from: message.from,
        channel: message.channel,
        author: messageAuthor(message, candidateName),
        at: message.at,
        items: [message],
      })
  }
  return groups
}

function GroupMark({ group }: { group: MessageGroup }) {
  if (group.from === 'agent') {
    return (
      <span className="rc-group-mark">
        <AgentMark />
      </span>
    )
  }
  if (group.from === 'person') return <Avatar name={group.items[0]?.onBehalfOf ?? app.peopleTeam} />
  return null
}

function Thread({
  items,
  candidateName,
  now,
}: {
  items: readonly Message[]
  candidateName: string
  now: Date
}) {
  const list = useRef<HTMLOListElement>(null)
  const atEnd = useRef(true)
  const seen = useRef(items.length)
  const [unseen, setUnseen] = useState(0)
  const count = items.length
  useEffect(() => {
    const node = list.current
    const added = count - seen.current
    seen.current = count
    if (!node) return
    if (atEnd.current) node.scrollTop = node.scrollHeight
    setUnseen((current) => nextUnseen(atEnd.current, current, added))
  }, [count])
  const onScroll = () => {
    const node = list.current
    if (!node) return
    atEnd.current = isAtEnd(node)
    if (atEnd.current) setUnseen(0)
  }
  const toEnd = () => {
    const node = list.current
    if (node) node.scrollTop = node.scrollHeight
    atEnd.current = true
    setUnseen(0)
  }
  return (
    <div className="rc-talk-log">
      <ol
        ref={list}
        className="rc-talk-thread"
        role="log"
        aria-live="polite"
        aria-label={interpolate(text.thread, { name: firstName(candidateName) })}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: the conversation scrolls on its own and must scroll from the keyboard
        tabIndex={0}
        onScroll={onScroll}
      >
        {groupMessages(items, candidateName).map((group) => (
          <li key={group.key} className={`rc-group ${group.from}`}>
            <span className="rc-group-meta">
              <GroupMark group={group} />
              <span className="rc-group-author">{group.author}</span>
              <time dateTime={group.at}>{formatRelativeTime(group.at, now)}</time>
              <span>{text.via[group.channel]}</span>
            </span>
            {group.items.map((message) => (
              <div key={message.id} className="rc-msg-bubble">
                <MessageText value={message.text} />
              </div>
            ))}
          </li>
        ))}
      </ol>
      {unseen > 0 ? (
        <button type="button" className="rc-talk-new" onClick={toEnd}>
          {plural(unseen, text.unseen)}
        </button>
      ) : null}
    </div>
  )
}

export function whoTalks(
  hold: ConversationHold,
  viewer: { id: string; name: string },
  history: readonly Message[],
): Talk {
  if (!hold.takenOverBy) return { by: 'agent' }
  const since = hold.takenOverAt
  if (hold.takenOverBy === viewer.id) return { by: 'viewer', name: viewer.name, since }
  const from = since ? Date.parse(since) - nameWindowMs : Number.NEGATIVE_INFINITY
  const written = history.findLast(
    (message) => message.from === 'person' && message.onBehalfOf && Date.parse(message.at) >= from,
  )
  return { by: 'other', name: written?.onBehalfOf ?? null, since }
}

export function conversationChannel(history: readonly Message[]): Message['channel'] | null {
  return history.at(-1)?.channel ?? null
}

export function talkTitle(talk: Talk, name: string): string {
  if (talk.by === 'agent') return interpolate(text.agent, { name })
  if (talk.by === 'viewer') return interpolate(text.you, { name })
  return interpolate(text.other, { person: talk.name ? firstName(talk.name) : text.someone, name })
}

export function talkHint(talk: Talk, name: string, now: Date, closed: boolean, agentHint: string): string {
  if (talk.by === 'agent') return interpolate(closed ? text.closedHint : agentHint, { name })
  const held = interpolate(text.heldHint, { name })
  return talk.since ? `${held} ${interpolate(text.since, { time: formatClockOrDay(talk.since, now) })}` : held
}

function TalkMark({ talk }: { talk: Talk }) {
  if (talk.by === 'agent') {
    return (
      <span className="rc-talk-mark">
        <AgentMark />
      </span>
    )
  }
  if (talk.name) return <Avatar name={talk.name} />
  return (
    <span className="rc-talk-mark">
      <UsersThree aria-hidden="true" />
    </span>
  )
}

export function WriteToCandidate({
  name,
  channel,
  onWrite,
}: {
  name: string
  channel: Message['channel'] | null
  onWrite: (text: string) => Promise<string | null>
}) {
  const inputId = useId()
  const hintId = useId()
  const [value, setValue] = useState('')
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle')
  const [error, setError] = useState<string | null>(null)
  const send = () => {
    const body = value.trim()
    if (!body || state === 'sending') return
    setState('sending')
    setError(null)
    onWrite(body).then((failure) => {
      if (failure) {
        setError(failure)
        setState('idle')
        return
      }
      setValue('')
      setState('sent')
    })
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    send()
  }
  const shortcut = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault()
      send()
    }
  }
  return (
    <form className="rc-compose" onSubmit={submit}>
      <label htmlFor={inputId} className="e-visually-hidden">
        {interpolate(text.write, { name })}
      </label>
      <Textarea
        id={inputId}
        className="rc-compose-input"
        value={value}
        rows={3}
        maxLength={4000}
        placeholder={interpolate(text.writePlaceholder, { name })}
        aria-describedby={channel ? hintId : undefined}
        aria-invalid={error ? true : undefined}
        onKeyDown={shortcut}
        onChange={(event) => {
          setValue(event.target.value)
          if (state === 'sent') setState('idle')
        }}
      />
      <div className="rc-compose-foot">
        {channel ? (
          <span id={hintId} className="rc-compose-hint">
            {text.channel[channel]}
          </span>
        ) : null}
        <Button type="submit" variant="primary" size="sm" disabled={state === 'sending' || !value.trim()}>
          <PaperPlaneRight aria-hidden="true" />
          {state === 'sending' ? text.sending : text.send}
        </Button>
      </div>
      {error ? (
        <p className="rc-error" role="alert">
          {error}
        </p>
      ) : (
        <p className="rc-ask-status" role="status">
          {state === 'sent' ? text.sent : ''}
        </p>
      )}
    </form>
  )
}

export type WaitingReply = NonNullable<Application['waitingReply']>

export type ReplyActions = {
  approve: (draftId: string, body: string) => Promise<string | null>
  discard: (draftId: string) => Promise<string | null>
}

export function replyActionsFor(
  send: {
    approve: (draftId: string, body: string) => Promise<void>
    discard: (draftId: string) => Promise<void>
  },
  done: (note: string | null) => void,
): ReplyActions {
  const settle = async (action: Promise<void>, note: string | null): Promise<string | null> => {
    try {
      await action
    } catch (error) {
      return error instanceof ApiError && error.status === 409 ? text.reply.gone : messages.actionFailed
    }
    done(note)
    return null
  }
  return {
    approve: (draftId, body) => settle(send.approve(draftId, body), null),
    discard: (draftId) => settle(send.discard(draftId), text.reply.discarded),
  }
}

export function ReplyReview({
  name,
  reply,
  actions,
}: {
  name: string
  reply: WaitingReply
  actions: ReplyActions
}) {
  const inputId = useId()
  const hintId = useId()
  const [value, setValue] = useState(reply.body)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const ref = useAutoGrow(value)
  const run = (action: () => Promise<string | null>) => {
    if (busy) return
    setBusy(true)
    setError(null)
    action().then((failure) => {
      setBusy(false)
      setError(failure)
    })
  }
  return (
    <form
      className="rc-compose"
      onSubmit={(event) => {
        event.preventDefault()
        if (value.trim()) run(() => actions.approve(reply.id, value.trim()))
      }}
    >
      <label htmlFor={inputId} className="rc-reply-by">
        <AiMark />
        {text.reply.by}
        <span className="e-visually-hidden">. {interpolate(text.reply.label, { name })}</span>
      </label>
      <Textarea
        ref={ref}
        id={inputId}
        className="rc-compose-input rc-reply-input"
        value={value}
        rows={2}
        maxLength={4000}
        aria-describedby={hintId}
        aria-invalid={error ? true : undefined}
        onChange={(event) => setValue(event.target.value)}
      />
      <div className="rc-compose-foot rc-reply-foot">
        <span id={hintId} className="rc-compose-hint">
          {reply.windowClosed ? (
            <>
              <StatusDot status="warn" /> {text.reply.windowClosed}
            </>
          ) : (
            text.channel[reply.channel]
          )}
        </span>
        <Button
          variant="quiet"
          size="sm"
          disabled={busy}
          onClick={() => run(() => actions.discard(reply.id))}
        >
          {text.reply.discard}
        </Button>
        <Button type="submit" variant="primary" size="sm" disabled={busy || !value.trim()}>
          {reply.windowClosed ? text.reply.sendEmail : text.send}
        </Button>
      </div>
      {error ? (
        <p className="rc-error" role="alert">
          {error}
        </p>
      ) : null}
    </form>
  )
}

export function ConversationPanel({
  candidateName,
  talk,
  canHold,
  channel,
  history,
  closed = false,
  now,
  busy,
  failed,
  onTakeOver,
  onHandBack,
  onWrite,
  onAsk,
  agentHint = text.agentHint,
  head = true,
  reply = null,
  replyActions,
  note = null,
}: {
  candidateName: string
  talk: Talk
  canHold: boolean
  channel: Message['channel'] | null
  history: readonly Message[]
  closed?: boolean
  now: Date
  busy: boolean
  failed: boolean
  onTakeOver: () => void
  onHandBack: () => void
  onWrite: (text: string) => Promise<string | null>
  onAsk?: (text: string) => Promise<void>
  agentHint?: string
  head?: boolean
  reply?: WaitingReply | null
  replyActions?: ReplyActions
  note?: string | null
}) {
  const titleId = useId()
  const name = firstName(candidateName)
  const waiting = talk.by === 'agent' && !closed && replyActions ? reply : null
  return (
    <section
      className={`rc-talk ${talk.by}`}
      aria-labelledby={head ? titleId : undefined}
      aria-label={head ? undefined : talkTitle(talk, name)}
    >
      {head ? (
        <div className="rc-talk-head">
          <TalkMark talk={talk} />
          <div className="rc-talk-text" aria-live="polite">
            <h2 id={titleId} className="rc-talk-title">
              {talkTitle(talk, name)}
            </h2>
            <p className="rc-talk-hint">
              {waiting ? text.reply.hint : talkHint(talk, name, now, closed, agentHint)}
            </p>
          </div>
          {canHold ? (
            talk.by === 'viewer' ? (
              <Button size="sm" disabled={busy} onClick={onHandBack}>
                {text.handBack}
              </Button>
            ) : (
              <Button size="sm" disabled={busy} onClick={onTakeOver}>
                {text.takeOver}
              </Button>
            )
          ) : null}
        </div>
      ) : null}
      {failed ? (
        <p className="rc-error" role="alert">
          {messages.actionFailed}
        </p>
      ) : null}
      {history.length > 0 ? (
        <Thread items={history} candidateName={candidateName} now={now} />
      ) : (
        <p className="rc-talk-empty">{interpolate(text.empty, { name })}</p>
      )}
      {waiting && replyActions ? (
        <ReplyReview key={waiting.id} name={name} reply={waiting} actions={replyActions} />
      ) : null}
      {note ? (
        <p className="rc-reply-note" role="status">
          {note}
        </p>
      ) : null}
      {talk.by === 'agent' && !closed && !waiting && onAsk ? (
        <AskAgent
          label={app.ask}
          placeholder={interpolate(app.askPlaceholder, { name })}
          sent={app.askSent}
          onAsk={onAsk}
        />
      ) : null}
      {talk.by === 'viewer' ? <WriteToCandidate name={name} channel={channel} onWrite={onWrite} /> : null}
    </section>
  )
}
