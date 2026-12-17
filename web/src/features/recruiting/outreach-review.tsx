import { ArrowSquareOut, Copy } from '@phosphor-icons/react'
import { type ReactNode, useEffect, useId, useRef, useState } from 'react'
import { interpolate, plural } from '../../i18n/format.js'
import { AiMark, RollNumber } from '../../ui/ai.js'
import { Button } from '../../ui/button.js'
import type { OutreachDraft, Prospect } from './api/schemas.js'
import { messages } from './messages.js'

const text = messages.opening.outreach

export const removeUndoMs = 5_000
export const leaveMs = 300

export function waitingOutreach(prospects: readonly Prospect[]): Prospect[] {
  return prospects.filter((prospect) => prospect.status === 'found' && prospect.email)
}

export function fixedPart(email: NonNullable<Prospect['email']>, manual = false): string {
  const whole = manual ? email.manual : email.body
  const start = whole.indexOf(email.opening)
  if (start < 0) return ''
  return whole.slice(start + email.opening.length).trim()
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

type Contact = 'idle' | 'copied' | 'copy_failed' | 'marking' | 'failed'

function Draft({
  prospect,
  busy,
  onSave,
  onContacted,
}: {
  prospect: Prospect
  busy: boolean
  onSave: (draft: OutreachDraft) => Promise<void>
  onContacted: () => Promise<void>
}) {
  const email = prospect.email
  const manual = !prospect.hasEmail
  const [contact, setContact] = useState<Contact>('idle')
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
        {edited ? text.editedBy : manual ? text.manualBy : messages.opening.preview.by}
      </figcaption>
      {manual ? null : (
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
        <span>{manual ? text.message : text.opening}</span>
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
      <p className="rc-outreach-fixed">{fixedPart(email, manual)}</p>
      <p className="rc-outreach-note" role="status">
        {contact === 'copied'
          ? text.copied
          : contact === 'copy_failed'
            ? text.copyFailed
            : contact === 'failed'
              ? text.contactFailed
              : saving === 'saving'
                ? text.saving
                : saving === 'saved'
                  ? text.saved
                  : saving === 'failed'
                    ? text.saveFailed
                    : manual
                      ? text.manualFixed
                      : text.fixed}
      </p>
      {manual ? (
        <div className="rc-outreach-manual">
          <Button
            size="sm"
            disabled={busy || contact === 'marking'}
            onClick={() => {
              const message = [opening.trim(), fixedPart(email, true)].filter(Boolean).join('\n\n')
              if (prospect.profileUrl) window.open(prospect.profileUrl, '_blank', 'noopener,noreferrer')
              Promise.resolve()
                .then(() => navigator.clipboard.writeText(message))
                .then(
                  () => setContact('copied'),
                  () => setContact('copy_failed'),
                )
            }}
          >
            <Copy aria-hidden="true" />
            {text.copyOpen}
          </Button>
          <Button
            size="sm"
            disabled={busy || contact === 'marking'}
            onClick={() => {
              setContact('marking')
              onContacted().catch(() => setContact('failed'))
            }}
          >
            {isLinkedIn(prospect.profileUrl) ? text.contactedLinkedIn : text.contactedElsewhere}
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
            {prospect.hasEmail ? prospect.foundWhere : `${prospect.foundWhere} · ${text.noEmail}`}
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
}: {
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
  const [contacted, setContacted] = useState<string | null>(null)
  const timers = useRef<{ leave?: ReturnType<typeof setTimeout>; undo?: ReturnType<typeof setTimeout> }>({})
  const pending = useRef<Prospect | null>(null)
  const discard = useRef(onDiscard)
  discard.current = onDiscard
  const latest = useRef(list)
  latest.current = list

  useEffect(() => {
    const current = timers.current
    return () => {
      clearTimeout(current.leave)
      clearTimeout(current.undo)
      if (pending.current) discard.current(pending.current.id)
    }
  }, [])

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

  const markContacted = async (prospect: Prospect) => {
    await onContacted(prospect.id)
    commit()
    setLeaving(prospect.id)
    clearTimeout(timers.current.leave)
    timers.current.leave = setTimeout(() => {
      const items = latest.current
      const index = items.findIndex((item) => item.id === prospect.id)
      const rest = items.filter((item) => item.id !== prospect.id)
      setLeaving(null)
      setList(rest)
      setContacted(prospect.name)
      setSelectedId((current) =>
        current === prospect.id ? (rest[Math.min(index, rest.length - 1)]?.id ?? null) : current,
      )
    }, leaveMs)
  }

  const undo = () => {
    clearTimeout(timers.current.undo)
    const back = removed
    pending.current = null
    setRemoved(null)
    if (!back) return
    setList((items) => [...items.slice(0, back.index), back.prospect, ...items.slice(back.index)])
  }

  const selected = list.find((prospect) => prospect.id === selectedId) ?? null
  const count = list.length
  const withEmail = list.filter((prospect) => prospect.hasEmail).length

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
        <p className="rc-outreach-note" role="status">
          {interpolate(text.contacted, { name: contacted })}
        </p>
      ) : null}
      <div className="rc-decision-actions">
        {withEmail > 0 ? (
          <Button
            size="sm"
            variant="primary"
            disabled={busy}
            aria-label={`${text.sendPrefix} ${withEmail}`}
            onClick={() => {
              commit()
              onSend(list.filter((prospect) => prospect.hasEmail).map((prospect) => prospect.id))
            }}
          >
            <span>
              {text.sendPrefix} <RollNumber value={withEmail}>{String(withEmail)}</RollNumber>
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
