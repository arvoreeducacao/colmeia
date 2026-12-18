import { PaperPlaneRight, UsersThree } from '@phosphor-icons/react'
import { type FormEvent, type KeyboardEvent, useEffect, useId, useRef, useState } from 'react'
import { interpolate, plural } from '../../i18n/format.js'
import { Avatar } from '../../ui/avatar.js'
import { Button } from '../../ui/button.js'
import { Textarea } from '../../ui/input.js'
import type { Application, ConversationHold } from './api/schemas.js'
import { AskAgent } from './ask-agent.js'
import { formatClockOrDay, formatRelativeTime } from './format.js'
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

const bubbleClass: Record<Message['from'], string> = {
  candidate: 'rc-bubble',
  agent: 'rc-bubble ours',
  person: 'rc-bubble ours person',
}

export function messageAuthor(message: Message, candidateName: string): string {
  if (message.from === 'candidate') return firstName(candidateName)
  if (message.from === 'agent') {
    return message.onBehalfOf ? interpolate(app.agentFor, { person: message.onBehalfOf }) : app.ai
  }
  return message.onBehalfOf ?? app.peopleTeam
}

type Scroll = { scrollHeight: number; scrollTop: number; clientHeight: number }

const endSlackPx = 24

export function isAtEnd(node: Scroll): boolean {
  return node.scrollHeight - node.scrollTop - node.clientHeight <= endSlackPx
}

export function nextUnseen(atEnd: boolean, unseen: number, added: number): number {
  return atEnd ? 0 : unseen + Math.max(added, 0)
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
        className="rc-chat rc-talk-thread"
        role="log"
        aria-live="polite"
        aria-label={interpolate(text.thread, { name: firstName(candidateName) })}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: the conversation scrolls on its own and must scroll from the keyboard
        tabIndex={0}
        onScroll={onScroll}
      >
        {items.map((message) => (
          <li key={message.id} className={bubbleClass[message.from]}>
            <span className="rc-bubble-meta">
              {messageAuthor(message, candidateName)}
              {' · '}
              <time dateTime={message.at}>{formatRelativeTime(message.at, now)}</time>
            </span>
            {message.text}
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

function talkTitle(talk: Talk, name: string): string {
  if (talk.by === 'agent') return interpolate(text.agent, { name })
  if (talk.by === 'viewer') return interpolate(text.you, { name })
  return interpolate(text.other, { person: talk.name ? firstName(talk.name) : text.someone, name })
}

function talkHint(talk: Talk, name: string, now: Date, closed: boolean, agentHint: string): string {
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
}) {
  const titleId = useId()
  const name = firstName(candidateName)
  return (
    <section className={`rc-talk ${talk.by}`} aria-labelledby={titleId}>
      <div className="rc-talk-head">
        <TalkMark talk={talk} />
        <div className="rc-talk-text" aria-live="polite">
          <h2 id={titleId} className="rc-talk-title">
            {talkTitle(talk, name)}
          </h2>
          <p className="rc-talk-hint">{talkHint(talk, name, now, closed, agentHint)}</p>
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
      {talk.by === 'agent' && !closed && onAsk ? (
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
