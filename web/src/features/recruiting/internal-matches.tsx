import { ArrowClockwise, Check, Copy } from '@phosphor-icons/react'
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { interpolate } from '../../i18n/format.js'
import { AiMark } from '../../ui/ai.js'
import { useAutoGrow } from '../../ui/auto-grow.js'
import { Avatar } from '../../ui/avatar.js'
import { Button } from '../../ui/button.js'
import { Checkbox } from '../../ui/checkbox.js'
import { HelpTip } from '../../ui/help-tip.js'
import type { InternalMatch, InternalMatches } from './api/schemas.js'
import { messages } from './messages.js'
import { useRecruiting } from './recruiting-context.js'

const text = messages.internal

export const holdMs = 5000

export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? name
}

export function personLine(person: NonNullable<InternalMatch['person']>): string {
  const tenure =
    person.tenureMonths === null
      ? null
      : person.tenureMonths === 1
        ? text.tenureOne
        : interpolate(text.tenure, { count: person.tenureMonths })
  return [person.position, person.team, tenure].filter(Boolean).join(' · ')
}

export function shownEvidence(match: InternalMatch): InternalMatch['evidence'] {
  return match.evidence
    .filter((item) => item.kind === 'review' || item.kind === 'development')
    .map((item) => ({ ...item, text: evidenceText(item.kind, item.text) }))
}

function evidenceText(kind: InternalMatch['evidence'][number]['kind'], value: string): string {
  const label = text.evidence[kind]
  const bare = value.trim().startsWith(`${label} `) ? value.trim().slice(label.length + 1) : value.trim()
  return bare.replace(/^["“'](.*)["”']$/s, '$1')
}

export function doneLine(match: InternalMatch): string {
  const name = firstName(match.person?.name ?? '')
  if (match.sentVia === 'slack')
    return match.leaderTold && match.leader
      ? interpolate(text.invitedSlackLeader, { leader: firstName(match.leader.name), name })
      : interpolate(text.invitedSlack, { name })
  return interpolate(text.invitedByHand, { name })
}

function DraftField({
  label,
  value,
  original,
  aiWritten,
  onChange,
  onBlur,
}: {
  label: string
  value: string
  original: string
  aiWritten: boolean
  onChange: (value: string) => void
  onBlur: () => void
}) {
  const ref = useAutoGrow(value)
  const fresh = aiWritten && value === original
  return (
    <label className={fresh ? 'rc-int-draft e-ai-draft' : 'rc-int-draft e-ai-draft is-owned'}>
      <span className="rc-int-draft-label">{label}</span>
      <textarea
        ref={ref}
        className="rc-int-text"
        value={value}
        rows={3}
        onChange={(event) => onChange(event.target.value)}
        onBlur={onBlur}
      />
      {fresh ? (
        <span className="rc-int-caption">
          <AiMark />
          {text.aiCaption}
        </span>
      ) : null}
    </label>
  )
}

function Invited({ match }: { match: InternalMatch }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="rc-int-done" role="status">
      <p>
        <Check className="rc-int-ok" aria-hidden="true" />
        {doneLine(match)}
      </p>
      {match.sentVia === 'by_hand' ? (
        <>
          <blockquote className="rc-int-quote">{match.message}</blockquote>
          <Button
            size="sm"
            onClick={() => {
              navigator.clipboard?.writeText(match.message).then(
                () => setCopied(true),
                () => {},
              )
            }}
          >
            <Copy aria-hidden="true" />
            {copied ? text.copied : text.copy}
          </Button>
        </>
      ) : null}
    </div>
  )
}

export function MatchCard({
  match,
  canSend,
  busy,
  onInvite,
  onSkip,
  onSave,
  open = false,
}: {
  match: InternalMatch
  open?: boolean
  canSend: boolean
  busy: boolean
  onInvite: (match: InternalMatch, message: string, leaderNote: string | null) => void
  onSkip: (match: InternalMatch) => void
  onSave: (match: InternalMatch, changes: { message?: string; leaderNote?: string }) => void
}) {
  const titleId = useId()
  const [shown, setShown] = useState(open)
  const [message, setMessage] = useState(match.message)
  const [note, setNote] = useState(match.leaderNote ?? '')
  const [tellLeader, setTellLeader] = useState(match.leader !== null && match.leaderNote !== null)
  const person = match.person
  if (!person) return null
  const leader = match.leader ? firstName(match.leader.name) : null
  const ready = message.trim() !== '' && (!tellLeader || note.trim() !== '')
  return (
    <li className="rc-int-item e-enter" aria-labelledby={titleId}>
      <div className="rc-int-head">
        <Avatar name={person.name} personId={person.id} />
        <div>
          <b id={titleId} className="rc-int-name">
            {person.name}
          </b>
          <p className="rc-int-meta e-muted">{personLine(person)}</p>
        </div>
      </div>
      <p className="rc-int-why">
        <AiMark />
        {match.why}
      </p>
      <ul className="rc-int-evidence">
        {shownEvidence(match).map((item) => (
          <li key={`${item.kind}-${item.text}`}>
            <span className="rc-int-kind">{text.evidence[item.kind]}</span>
            {item.text}
          </li>
        ))}
      </ul>
      {match.status === 'invited' ? (
        <Invited match={match} />
      ) : (
        <>
          <button
            type="button"
            className="rc-int-toggle"
            aria-expanded={shown}
            onClick={() => setShown((value) => !value)}
          >
            {shown ? text.hideMessage : text.showMessage}
          </button>
          {shown ? (
            <div className="rc-int-drafts">
              <DraftField
                label={interpolate(text.messageLabel, { name: firstName(person.name) })}
                value={message}
                original={match.message}
                aiWritten={match.aiWritten.message}
                onChange={setMessage}
                onBlur={() => {
                  if (message.trim() && message !== match.message) onSave(match, { message })
                }}
              />
              {leader && match.leaderNote !== null ? (
                <>
                  <span className="rc-int-tell">
                    <Checkbox checked={tellLeader} onChange={setTellLeader}>
                      {interpolate(text.tellLeader, { leader })}
                    </Checkbox>
                    <HelpTip label={interpolate(text.tellLeader, { leader })} text={text.tellLeaderHelp} />
                  </span>
                  {tellLeader ? (
                    <DraftField
                      label={interpolate(text.leaderLabel, { leader })}
                      value={note}
                      original={match.leaderNote}
                      aiWritten={match.aiWritten.leaderNote}
                      onChange={setNote}
                      onBlur={() => {
                        if (note.trim() && note !== match.leaderNote) onSave(match, { leaderNote: note })
                      }}
                    />
                  ) : null}
                </>
              ) : null}
            </div>
          ) : null}
          <div className="rc-int-actions">
            <Button
              size="sm"
              variant="primary"
              disabled={busy || !ready}
              onClick={() => onInvite(match, message.trim(), tellLeader && leader ? note.trim() : null)}
            >
              {canSend ? text.invite : text.inviteByHand}
            </Button>
            <Button size="sm" disabled={busy} onClick={() => onSkip(match)}>
              {text.skip}
            </Button>
          </div>
        </>
      )}
    </li>
  )
}

type Held = { kind: 'invite' | 'skip'; match: InternalMatch; timer: ReturnType<typeof setTimeout> | null }

export function InternalMatchesView({
  data,
  checking,
  failed,
  held,
  onInvite,
  onSkip,
  onUndo,
  onSave,
  onCheck,
}: {
  data: InternalMatches
  checking: boolean
  failed: boolean
  held: Held | null
  onInvite: (match: InternalMatch, message: string, leaderNote: string | null) => void
  onSkip: (match: InternalMatch) => void
  onUndo: () => void
  onSave: (match: InternalMatch, changes: { message?: string; leaderNote?: string }) => void
  onCheck: () => void
}) {
  const headingId = useId()
  const help = interpolate(text.help, { months: data.minTenureMonths })
  const shown = data.matches.filter((match) => match.id !== held?.match.id)
  const firstOpen = shown.find((match) => match.status === 'proposed')?.id ?? null
  const status = checking
    ? text.checking
    : data.checkedAt === null
      ? text.notChecked
      : data.matches.length === 0
        ? text.none
        : null
  return (
    <section className="rc-internal" aria-labelledby={headingId}>
      <h2 id={headingId} className="rc-h">
        {text.title} <span className="rc-h-count e-muted e-num">{shown.length}</span>
        <HelpTip label={text.title} text={help} />
      </h2>
      <p className="rc-int-lead e-muted">{text.lead}</p>
      {held ? (
        <p className="rc-outcome rc-sent" role="status">
          {interpolate(held.kind === 'invite' ? text.sending : text.skipped, {
            name: firstName(held.match.person?.name ?? ''),
          })}
          <button type="button" className="rc-undo" onClick={onUndo}>
            {text.undo}
          </button>
        </p>
      ) : null}
      {status ? (
        <p className="e-muted" role="status" aria-busy={checking}>
          {checking ? <AiMark state="working" /> : null}
          {status}
        </p>
      ) : null}
      {shown.length > 0 ? (
        <ul className="rc-int-list">
          {shown.map((match) => (
            <MatchCard
              key={match.id}
              match={match}
              open={match.id === firstOpen}
              canSend={data.canSend}
              busy={checking || held !== null}
              onInvite={onInvite}
              onSkip={onSkip}
              onSave={onSave}
            />
          ))}
        </ul>
      ) : null}
      {failed ? (
        <p className="rc-error" role="alert">
          {text.failed}
        </p>
      ) : null}
      <Button size="sm" variant="quiet" disabled={checking || held !== null} onClick={onCheck}>
        <ArrowClockwise aria-hidden="true" />
        {text.checkAgain}
      </Button>
    </section>
  )
}

export function InternalMatchesSection({ openingId }: { openingId: string }) {
  const { client } = useRecruiting()
  const [data, setData] = useState<InternalMatches | null>(null)
  const [checking, setChecking] = useState(false)
  const [failed, setFailed] = useState(false)
  const [held, setHeld] = useState<Held | null>(null)
  const pending = useRef<{ run: () => Promise<unknown>; timer: ReturnType<typeof setTimeout> } | null>(null)

  useEffect(() => {
    let live = true
    client.listInternalMatches(openingId).then(
      (loaded) => live && setData(loaded),
      () => live && setData(null),
    )
    return () => {
      live = false
    }
  }, [client, openingId])

  useEffect(() => {
    const flush = () => {
      const current = pending.current
      if (!current) return
      pending.current = null
      clearTimeout(current.timer)
      current.run().catch(() => {})
    }
    window.addEventListener('pagehide', flush)
    return () => {
      window.removeEventListener('pagehide', flush)
      flush()
    }
  }, [])

  const apply = useCallback((run: () => Promise<InternalMatches>) => {
    setFailed(false)
    return run().then(setData, () => setFailed(true))
  }, [])

  if (!data) return null

  const hold = (kind: Held['kind'], match: InternalMatch, run: () => Promise<InternalMatches>) => {
    const timer = setTimeout(() => {
      pending.current = null
      setHeld(null)
      if (kind === 'invite') apply(run)
    }, holdMs)
    pending.current = kind === 'invite' ? { run, timer } : null
    setHeld({ kind, match, timer })
  }

  return (
    <InternalMatchesView
      data={data}
      checking={checking}
      failed={failed}
      held={held}
      onInvite={(match, message, leaderNote) =>
        hold('invite', match, () => client.inviteInternalMatch(match.id, { message, leaderNote }))
      }
      onSkip={(match) => {
        apply(() => client.dismissInternalMatch(match.id))
        hold('skip', match, () => client.restoreInternalMatch(match.id))
      }}
      onUndo={() => {
        const current = held
        if (!current) return
        if (current.timer) clearTimeout(current.timer)
        pending.current = null
        setHeld(null)
        if (current.kind === 'skip') apply(() => client.restoreInternalMatch(current.match.id))
      }}
      onSave={(match, changes) => {
        apply(() => client.editInternalMatch(match.id, changes))
      }}
      onCheck={() => {
        setChecking(true)
        apply(() => client.checkInternalMatches(openingId)).finally(() => setChecking(false))
      }}
    />
  )
}
