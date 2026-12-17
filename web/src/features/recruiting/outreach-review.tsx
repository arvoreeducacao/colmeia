import { ArrowSquareOut, Check, Copy } from '@phosphor-icons/react'
import { type ReactNode, useEffect, useId, useRef, useState } from 'react'
import { interpolate, plural } from '../../i18n/format.js'
import { AiMark, RollNumber } from '../../ui/ai.js'
import { Button } from '../../ui/button.js'
import type { OutreachDraft, Prospect, SendRoom } from './api/schemas.js'
import { messages } from './messages.js'

const text = messages.opening.outreach

export const removeUndoMs = 5_000
export const leaveMs = 300
export const copiedMs = 1_100

export function waitingOutreach(prospects: readonly Prospect[]): Prospect[] {
  return prospects.filter((prospect) => prospect.status === 'found' && prospect.email)
}

export function fixedPart(email: NonNullable<Prospect['email']>, manual = false): string {
  const whole = manual ? email.manual : email.body
  const start = whole.indexOf(email.opening)
  if (start < 0) return ''
  return whole.slice(start + email.opening.length).trim()
}

export function leftForTomorrow(list: readonly Prospect[], room: SendRoom | null | undefined): number {
  if (!room) return 0
  const email = list.filter((prospect) => prospect.hasEmail).length
  const linkedIn = list.filter((prospect) => !prospect.hasEmail && prospect.linkedIn !== null).length
  return (
    Math.max(0, email - room.email) + (room.linkedIn === null ? 0 : Math.max(0, linkedIn - room.linkedIn))
  )
}

export function sendable(prospect: Prospect): boolean {
  return prospect.hasEmail || prospect.linkedIn !== null
}

export function isLinkedIn(url: string | null): boolean {
  if (!url) return false
  try {
    return /(^|\.)linkedin\.com$/i.test(new URL(url).hostname)
  } catch {
    return false
  }
}

function sourceName(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

type Contact = 'idle' | 'copied' | 'copy_failed'

function Draft({
  prospect,
  busy,
  onSave,
  onContacted,
}: {
  prospect: Prospect
  busy: boolean
  onSave: (draft: OutreachDraft) => Promise<void>
  onContacted: () => void
}) {
  const email = prospect.email
  const viaLinkedIn = !prospect.hasEmail && prospect.linkedIn !== null
  const manual = !prospect.hasEmail && !viaLinkedIn
  const noSubject = !prospect.hasEmail
  const [contact, setContact] = useState<Contact>('idle')
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(copiedTimer.current), [])
  const linkedIn = isLinkedIn(prospect.profileUrl)
  const subjectId = useId()
  const openingId = useId()
  const [subject, setSubject] = useState(email?.subject ?? '')
  const [opening, setOpening] = useState(email?.opening ?? '')
  const [edited, setEdited] = useState(false)
  const [saving, setSaving] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle')
  if (!email) return null
  const changed = subject.trim() !== email.subject || opening.trim() !== email.opening
  const save = () => {
    if (!changed || !subject.trim() || !opening.trim()) return
    setSaving('saving')
    onSave({ subject: subject.trim(), opening: opening.trim() }).then(
      () => setSaving('saved'),
      () => setSaving('failed'),
    )
  }
  return (
    <figure className={edited ? 'rc-outreach-draft is-edited' : 'rc-outreach-draft'}>
      <figcaption className={edited ? 'rc-preview-by is-human' : 'rc-preview-by'}>
        <AiMark />
        {edited
          ? text.editedBy
          : viaLinkedIn
            ? interpolate(text.byLinkedIn, { name: prospect.linkedIn?.by ?? '' })
            : manual
              ? linkedIn
                ? text.manualByLinkedIn
                : text.manualByProfile
              : messages.opening.preview.by}
      </figcaption>
      {viaLinkedIn && email.note ? (
        <div className="rc-outreach-field">
          <span>{text.invite}</span>
          <p className="rc-outreach-fixed">{email.note}</p>
          <span className="rc-outreach-count">
            {interpolate(text.noteCount, { count: String(email.note.length), limit: '300' })}
          </span>
        </div>
      ) : null}
      {noSubject ? null : (
        <label className="rc-outreach-field" htmlFor={subjectId}>
          <span>{text.subject}</span>
          <input
            id={subjectId}
            value={subject}
            maxLength={160}
            disabled={busy}
            onChange={(event) => {
              setEdited(true)
              setSubject(event.target.value)
            }}
            onBlur={save}
          />
        </label>
      )}
      <label className="rc-outreach-field" htmlFor={openingId}>
        <span>{viaLinkedIn ? text.afterInvite : noSubject ? text.message : text.opening}</span>
        <textarea
          id={openingId}
          value={opening}
          rows={5}
          maxLength={2000}
          disabled={busy}
          onChange={(event) => {
            setEdited(true)
            setOpening(event.target.value)
          }}
          onBlur={save}
        />
      </label>
      <p className="rc-outreach-fixed">{fixedPart(email, noSubject)}</p>
      <p className="rc-outreach-note" role="status">
        {contact === 'copied'
          ? text.copied
          : contact === 'copy_failed'
            ? text.copyFailed
            : saving === 'saving'
              ? text.saving
              : saving === 'saved'
                ? text.saved
                : saving === 'failed'
                  ? text.saveFailed
                  : viaLinkedIn
                    ? text.linkedInFixed
                    : manual
                      ? text.manualFixed
                      : text.fixed}
      </p>
      {manual ? (
        <div className="rc-outreach-manual">
          <Button
            size="sm"
            disabled={busy}
            onClick={() => {
              const message = email.manual.includes(email.opening)
                ? email.manual.replace(email.opening, opening.trim())
                : [opening.trim(), fixedPart(email, true)].filter(Boolean).join('\n\n')
              if (prospect.profileUrl) window.open(prospect.profileUrl, '_blank', 'noopener,noreferrer')
              Promise.resolve()
                .then(() => navigator.clipboard.writeText(message))
                .then(
                  () => {
                    setContact('copied')
                    clearTimeout(copiedTimer.current)
                    copiedTimer.current = setTimeout(() => setContact('idle'), copiedMs)
                  },
                  () => setContact('copy_failed'),
                )
            }}
          >
            {contact === 'copied' ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
            {contact === 'copied' ? text.copiedButton : text.copyOpen}
          </Button>
          <Button size="sm" disabled={busy} onClick={onContacted}>
            {linkedIn ? text.contactedLinkedIn : text.contactedElsewhere}
          </Button>
        </div>
      ) : null}
    </figure>
  )
}

function Row({
  prospect,
  selected,
  leaving,
  busy,
  onSelect,
  onRemove,
}: {
  prospect: Prospect
  selected: boolean
  leaving: boolean
  busy: boolean
  onSelect: () => void
  onRemove: () => void
}) {
  const classes = ['rc-outreach-row', selected ? 'is-selected' : '', leaving ? 'is-leaving' : '']
  return (
    <li className={classes.filter(Boolean).join(' ')}>
      <button type="button" className="rc-outreach-pick" aria-pressed={selected} onClick={onSelect}>
        <span className="rc-outreach-who">
          <b className="rc-outreach-name">{prospect.name}</b>
          <span className="rc-outreach-where">
            {prospect.foundVia === 'past_candidate'
              ? prospect.headline
              : prospect.hasEmail
                ? prospect.foundWhere
                : prospect.linkedIn
                  ? `${prospect.foundWhere} · ${interpolate(text.inviteBy, { name: prospect.linkedIn.by })}`
                  : `${prospect.foundWhere} · ${text.noEmail}`}
          </span>
        </span>
        <span className="rc-outreach-why">
          <AiMark />
          {prospect.why}
        </span>
      </button>
      <span className="rc-outreach-tools">
        {prospect.profileUrl ? (
          <a
            className="rc-outreach-source"
            href={prospect.profileUrl}
            target="_blank"
            rel="noreferrer"
            title={sourceName(prospect.profileUrl)}
          >
            <ArrowSquareOut aria-hidden="true" />
            <span className="e-visually-hidden">
              {interpolate(text.sourceLabel, {
                name: prospect.name,
                source: sourceName(prospect.profileUrl),
              })}
            </span>
          </a>
        ) : null}
        <button
          type="button"
          className="rc-outreach-remove"
          disabled={busy}
          aria-label={interpolate(text.removeLabel, { name: prospect.name })}
          onClick={onRemove}
        >
          {text.remove}
        </button>
      </span>
    </li>
  )
}

export function OutreachReview({
  prospects,
  busy,
  onEdit,
  onDiscard,
  onContacted,
  onSend,
  onBack,
  room,
}: {
  room?: SendRoom | null
  prospects: readonly Prospect[]
  busy: boolean
  onEdit: (prospectId: string, draft: OutreachDraft) => Promise<Prospect>
  onDiscard: (prospectId: string) => void
  onContacted: (prospectId: string) => Promise<Prospect>
  onSend: (prospectIds: string[]) => void
  onBack: () => void
}) {
  const titleId = useId()
  const [list, setList] = useState<Prospect[]>(() => waitingOutreach(prospects))
  const [selectedId, setSelectedId] = useState<string | null>(list[0]?.id ?? null)
  const [leaving, setLeaving] = useState<string | null>(null)
  const [removed, setRemoved] = useState<{ prospect: Prospect; index: number } | null>(null)
  const [contacted, setContacted] = useState<{ prospect: Prospect; index: number } | null>(null)
  const [contactFailed, setContactFailed] = useState(false)
  const timers = useRef<{
    leave?: ReturnType<typeof setTimeout>
    undo?: ReturnType<typeof setTimeout>
    contact?: ReturnType<typeof setTimeout>
  }>({})
  const pending = useRef<Prospect | null>(null)
  const pendingContact = useRef<{ prospect: Prospect; index: number } | null>(null)
  const discard = useRef(onDiscard)
  discard.current = onDiscard
  const contact = useRef(onContacted)
  contact.current = onContacted
  const latest = useRef(list)
  latest.current = list

  useEffect(() => {
    const current = timers.current
    return () => {
      clearTimeout(current.leave)
      clearTimeout(current.undo)
      clearTimeout(current.contact)
      if (pending.current) discard.current(pending.current.id)
      if (pendingContact.current) contact.current(pendingContact.current.prospect.id).catch(() => {})
    }
  }, [])

  const putBack = (back: { prospect: Prospect; index: number }) =>
    setList((items) => [...items.slice(0, back.index), back.prospect, ...items.slice(back.index)])

  const commitContact = () => {
    clearTimeout(timers.current.contact)
    const done = pendingContact.current
    pendingContact.current = null
    setContacted(null)
    if (!done) return
    contact.current(done.prospect.id).catch(() => {
      putBack(done)
      setContactFailed(true)
    })
  }

  const commit = () => {
    clearTimeout(timers.current.undo)
    if (pending.current) discard.current(pending.current.id)
    pending.current = null
    setRemoved(null)
  }

  const remove = (prospect: Prospect) => {
    commit()
    clearTimeout(timers.current.leave)
    setLeaving(prospect.id)
    timers.current.leave = setTimeout(() => {
      const items = latest.current
      const index = items.findIndex((item) => item.id === prospect.id)
      const rest = items.filter((item) => item.id !== prospect.id)
      setLeaving(null)
      setList(rest)
      setRemoved({ prospect, index })
      setSelectedId((current) =>
        current === prospect.id ? (rest[Math.min(index, rest.length - 1)]?.id ?? null) : current,
      )
      pending.current = prospect
      timers.current.undo = setTimeout(commit, removeUndoMs)
    }, leaveMs)
  }

  const markContacted = (prospect: Prospect) => {
    commit()
    commitContact()
    setContactFailed(false)
    setLeaving(prospect.id)
    clearTimeout(timers.current.leave)
    timers.current.leave = setTimeout(() => {
      const items = latest.current
      const index = items.findIndex((item) => item.id === prospect.id)
      const rest = items.filter((item) => item.id !== prospect.id)
      setLeaving(null)
      setList(rest)
      setContacted({ prospect, index })
      setSelectedId((current) =>
        current === prospect.id ? (rest[Math.min(index, rest.length - 1)]?.id ?? null) : current,
      )
      pendingContact.current = { prospect, index }
      timers.current.contact = setTimeout(commitContact, removeUndoMs)
    }, leaveMs)
  }

  const undoContact = () => {
    clearTimeout(timers.current.contact)
    const back = pendingContact.current
    pendingContact.current = null
    setContacted(null)
    if (!back) return
    putBack(back)
    setSelectedId(back.prospect.id)
  }

  const undo = () => {
    clearTimeout(timers.current.undo)
    const back = removed
    pending.current = null
    setRemoved(null)
    if (!back) return
    putBack(back)
  }

  const selected = list.find((prospect) => prospect.id === selectedId) ?? null
  const count = list.length
  const withEmail = list.filter(sendable).length
  const tomorrow = leftForTomorrow(list, room)

  return (
    <article className="rc-decision rc-outreach" aria-labelledby={titleId}>
      <h3 id={titleId} className="rc-decision-title">
        {plural(count, text.title)}
      </h3>
      <p className="rc-decision-detail">{text.detail}</p>
      <ul className="rc-outreach-list" aria-label={text.listLabel}>
        {list.map((prospect, index) => (
          <WithRemoved key={prospect.id} removed={removed?.index === index ? removed : null} onUndo={undo}>
            <Row
              prospect={prospect}
              selected={prospect.id === selectedId}
              leaving={prospect.id === leaving}
              busy={busy}
              onSelect={() => setSelectedId(prospect.id)}
              onRemove={() => remove(prospect)}
            />
          </WithRemoved>
        ))}
        {removed && removed.index >= list.length ? <Removed removed={removed} onUndo={undo} /> : null}
      </ul>
      {selected ? (
        <Draft
          key={selected.id}
          prospect={selected}
          busy={busy}
          onSave={async (draft) => {
            const next = await onEdit(selected.id, draft)
            setList((items) => items.map((item) => (item.id === next.id ? { ...item, ...next } : item)))
          }}
          onContacted={() => markContacted(selected)}
        />
      ) : null}
      {contacted ? (
        <p className="rc-outreach-note e-enter e-fresh" role="status">
          {interpolate(
            isLinkedIn(contacted.prospect.profileUrl) ? text.contactedOnLinkedIn : text.contactedOnProfile,
            {
              name: contacted.prospect.name,
            },
          )}{' '}
          <button type="button" className="rc-undo" onClick={undoContact}>
            {messages.opening.undo}
          </button>
        </p>
      ) : contactFailed ? (
        <p className="rc-outreach-note" role="status">
          {text.contactFailed}
        </p>
      ) : null}
      <div className="rc-decision-actions">
        {withEmail > 0 ? (
          <Button
            size="sm"
            variant="primary"
            disabled={busy}
            aria-label={`${text.sendPrefix} ${withEmail}${tomorrow > 0 ? `, ${plural(tomorrow, text.tomorrow)}` : ''}`}
            onClick={() => {
              commit()
              commitContact()
              onSend(list.filter(sendable).map((prospect) => prospect.id))
            }}
          >
            <span>
              {text.sendPrefix} <RollNumber value={withEmail}>{String(withEmail)}</RollNumber>
              {tomorrow > 0 ? (
                <span className="rc-send-later"> · {plural(tomorrow, text.tomorrow)}</span>
              ) : null}
            </span>
          </Button>
        ) : null}
        <Button size="sm" disabled={busy} onClick={onBack}>
          {messages.opening.preview.back}
        </Button>
      </div>
      <p className="e-visually-hidden" role="status">
        {plural(count, text.countLabel)}
      </p>
    </article>
  )
}

function Removed({
  removed,
  onUndo,
}: {
  removed: { prospect: Prospect; index: number }
  onUndo: () => void
}) {
  return (
    <li className="rc-outreach-removed e-enter" role="status">
      {interpolate(text.removed, { name: removed.prospect.name })}
      <button type="button" className="rc-undo" onClick={onUndo}>
        {messages.opening.undo}
      </button>
    </li>
  )
}

function WithRemoved({
  removed,
  onUndo,
  children,
}: {
  removed: { prospect: Prospect; index: number } | null
  onUndo: () => void
  children: ReactNode
}) {
  return (
    <>
      {removed ? <Removed removed={removed} onUndo={onUndo} /> : null}
      {children}
    </>
  )
}
