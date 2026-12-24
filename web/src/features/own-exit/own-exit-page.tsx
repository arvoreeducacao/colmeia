import { CaretRight, SignOut } from '@phosphor-icons/react'
import { type FormEvent, useEffect, useState } from 'react'
import { Link } from 'react-router'
import { formatCalendarDate, interpolate } from '../../i18n/format.js'
import { pageTitle } from '../../shell/page-header.js'
import { AlertDialog } from '../../ui/alert-dialog.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { DatePicker } from '../../ui/date-picker.js'
import { EmptyState } from '../../ui/empty-state.js'
import { FieldLabel, FieldNotes, useFieldIds } from '../../ui/field.js'
import { Input, Textarea } from '../../ui/input.js'
import { ModelHead } from '../../ui/model-head.js'
import { ResourceView } from '../../ui/resource-view.js'
import { Select } from '../../ui/select.js'
import { localDate } from '../admission/view.js'
import { peopleRequestsMessages } from '../people-requests/messages.js'
import { useReloadable } from '../time/use-reloadable.js'
import {
  cancelOwnExit,
  loadOwnExit,
  type OwnAskInput,
  type OwnExit,
  OwnExitError,
  type OwnExitProblem,
  sendOwnExit,
} from './api.js'
import { ownExitMessages as t } from './messages.js'

type Draft = { lastDay: string | null; reasonId: string | null; comment: string; email: string }
type Problems = Partial<Record<'lastDay' | 'reasonId' | 'email', string>>

const day = (date: string) => formatCalendarDate(date, 'long')
const dayOfMoment = (at: string) => day(localDate(new Date(at)))

export const draftOf = (exit: OwnExit): Draft => ({
  lastDay: exit.suggestedLastDay,
  reasonId: null,
  comment: '',
  email: exit.email ?? '',
})

export function problemsOf(draft: Draft): Problems {
  const e = t.form.errors
  return {
    ...(draft.lastDay ? {} : { lastDay: e.lastDay }),
    ...(draft.reasonId ? {} : { reasonId: e.reason }),
    ...(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.email.trim()) ? {} : { email: e.email }),
  }
}

export function problemsFrom(code: OwnExitProblem): Problems | null {
  const e = t.form.errors
  if (code === 'work_email') return { email: e.workEmail }
  if (code === 'past_day') return { lastDay: e.lastDay }
  if (code === 'unknown_reason') return { reasonId: e.unknownReason }
  return null
}

const codeOf = (error: unknown): OwnExitProblem => (error instanceof OwnExitError ? error.code : 'failed')

export function OwnExitForm({
  exit,
  cancelled = false,
  send,
  onSent,
}: {
  exit: OwnExit
  cancelled?: boolean
  send: (input: OwnAskInput) => Promise<unknown>
  onSent: () => void
}) {
  const [draft, setDraft] = useState(() => draftOf(exit))
  const [problems, setProblems] = useState<Problems>({})
  const [asking, setAsking] = useState(false)
  const [state, setState] = useState<'idle' | 'busy' | 'failed' | 'closed'>('idle')
  const f = t.form
  const commentIds = useFieldIds({ label: f.comment, hint: f.commentHint })
  const emailIds = useFieldIds({ label: f.email, hint: f.emailHint, error: problems.email })
  const reasonName = exit.reasons.find((reason) => reason.id === draft.reasonId)?.name
  const set = (patch: Partial<Draft>) => {
    setDraft((current) => ({ ...current, ...patch }))
    setProblems((current) =>
      Object.fromEntries(Object.entries(current).filter(([field]) => !(field in patch))),
    )
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    const found = problemsOf(draft)
    setProblems(found)
    setState('idle')
    if (Object.keys(found).length === 0) setAsking(true)
  }
  const confirm = async () => {
    if (!draft.lastDay || !draft.reasonId) return
    setState('busy')
    try {
      await send({
        lastDay: draft.lastDay,
        reasonId: draft.reasonId,
        comment: draft.comment.trim() || null,
        email: draft.email.trim(),
      })
      setAsking(false)
      onSent()
    } catch (error) {
      const code = codeOf(error)
      if (code === 'already_asked') {
        setAsking(false)
        onSent()
        return
      }
      const found = problemsFrom(code)
      if (found) {
        setProblems(found)
        setState('idle')
        setAsking(false)
      } else setState(code === 'closed' ? 'closed' : 'failed')
    }
  }
  return (
    <div className="e-model">
      <ModelHead eyebrow={t.eyebrow} title={f.title} summary={f.summary} />
      {cancelled ? (
        <p className="oe-status" role="status">
          {t.cancelled}
        </p>
      ) : null}
      <form className="oe-form" noValidate onSubmit={submit}>
        <DatePicker
          label={f.lastDay}
          hint={f.lastDayHint}
          error={problems.lastDay}
          min={exit.today}
          max={exit.latestLastDay}
          value={draft.lastDay}
          onChange={(lastDay) => set({ lastDay })}
        />
        <Select
          label={f.reason}
          placeholder={f.reasonPlaceholder}
          error={problems.reasonId}
          options={exit.reasons.map((reason) => ({ value: reason.id, label: reason.name }))}
          value={draft.reasonId}
          onChange={(reasonId) => set({ reasonId })}
        />
        <div className="e-field">
          <FieldLabel ids={commentIds} label={f.comment} />
          <Textarea
            id={commentIds.controlId}
            rows={4}
            maxLength={2000}
            value={draft.comment}
            aria-describedby={commentIds.describedBy}
            onChange={(event) => set({ comment: event.target.value })}
          />
          <FieldNotes ids={commentIds} hint={f.commentHint} />
        </div>
        <div className="e-field">
          <FieldLabel ids={emailIds} label={f.email} />
          <Input
            id={emailIds.controlId}
            type="email"
            autoComplete="email"
            maxLength={254}
            value={draft.email}
            aria-invalid={problems.email ? true : undefined}
            aria-describedby={emailIds.describedBy}
            onChange={(event) => set({ email: event.target.value })}
          />
          <FieldNotes ids={emailIds} hint={f.emailHint} error={problems.email} />
        </div>
        <div className="oe-actions">
          <Button type="submit" variant="primary">
            {f.send}
          </Button>
        </div>
      </form>
      <AlertDialog
        open={asking}
        onOpenChange={(open) => {
          setAsking(open)
          if (!open) setState('idle')
        }}
        title={t.confirm.title}
        text={t.confirm.text}
        confirmLabel={state === 'busy' ? t.confirm.sending : t.confirm.yes}
        cancelLabel={t.confirm.no}
        busy={state === 'busy'}
        error={state === 'closed' ? f.errors.closed : state === 'failed' ? f.errors.failed : null}
        onConfirm={() => void confirm()}
      >
        <dl className="oe-facts is-compact">
          <div>
            <dt>{t.facts.lastDay}</dt>
            <dd>{draft.lastDay ? day(draft.lastDay) : null}</dd>
          </div>
          <div>
            <dt>{t.facts.reason}</dt>
            <dd>{reasonName}</dd>
          </div>
        </dl>
      </AlertDialog>
    </div>
  )
}

function CancelRequest({ cancel, onCancelled }: { cancel: () => Promise<unknown>; onCancelled: () => void }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const w = t.waiting
  const confirm = async () => {
    setBusy(true)
    setError(null)
    try {
      await cancel()
      setOpen(false)
      onCancelled()
    } catch (problem) {
      setError(codeOf(problem) === 'handled' ? w.handled : w.failed)
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <Button onClick={() => setOpen(true)}>{w.cancel}</Button>
      <AlertDialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next)
          setError(null)
        }}
        title={w.question}
        text={w.questionText}
        confirmLabel={w.cancel}
        cancelLabel={w.keep}
        busy={busy}
        error={error}
        onConfirm={() => void confirm()}
      />
    </>
  )
}

export function OwnExitSent({
  ask,
  cancel,
  onCancelled,
}: {
  ask: NonNullable<OwnExit['ask']>
  cancel: () => Promise<unknown>
  onCancelled: () => void
}) {
  const accepted = ask.state === 'accepted'
  const facts = [
    { label: accepted ? t.facts.lastDay : t.facts.wantedDay, value: ask.lastDay ? day(ask.lastDay) : null },
    { label: t.facts.reason, value: ask.reason },
    { label: t.facts.comment, value: ask.comment },
    { label: t.facts.email, value: ask.email },
  ].filter((fact) => fact.value !== null)
  const summary = accepted
    ? ask.lastDay
      ? interpolate(t.accepted.summary, { date: day(ask.lastDay) })
      : t.accepted.noDay
    : interpolate(t.waiting.summary, { date: dayOfMoment(ask.askedAt) })
  return (
    <div className="e-model">
      <ModelHead
        eyebrow={t.eyebrow}
        title={accepted ? t.accepted.title : t.waiting.title}
        summary={summary}
        actions={ask.canCancel ? <CancelRequest cancel={cancel} onCancelled={onCancelled} /> : null}
      />
      {facts.length > 0 ? (
        <dl className="oe-facts" aria-label={t.facts.label}>
          {facts.map((fact) => (
            <div key={fact.label}>
              <dt>{fact.label}</dt>
              <dd>{fact.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </div>
  )
}

export function OwnExitClosed({ cancelled = false }: { cancelled?: boolean }) {
  return (
    <EmptyState
      icon={SignOut}
      title={cancelled ? t.closed.cancelled : t.closed.title}
      text={t.closed.text}
      action={<ButtonLink to="/me/requests">{t.closed.back}</ButtonLink>}
    />
  )
}

export function OwnExitPage() {
  const { resource, reload } = useReloadable(() => loadOwnExit)
  const [cancelled, setCancelled] = useState(false)
  useEffect(() => {
    document.title = pageTitle(t.crumb)
  }, [])
  return (
    <>
      <header className="e-top">
        <nav className="rc-crumb" aria-label={t.crumb}>
          <Link className="rc-crumb-link" to="/me/requests">
            {peopleRequestsMessages.title}
          </Link>
          <CaretRight aria-hidden="true" />
          <span aria-current="page">{t.crumb}</span>
        </nav>
      </header>
      <div className="e-body">
        <ResourceView
          resource={resource}
          loading={t.loading}
          shape="form"
          heading
          columns={2}
          error={t.failure}
        >
          {(exit) =>
            exit.ask ? (
              <OwnExitSent
                ask={exit.ask}
                cancel={cancelOwnExit}
                onCancelled={() => {
                  setCancelled(true)
                  reload()
                }}
              />
            ) : !exit.open ? (
              <OwnExitClosed cancelled={cancelled} />
            ) : (
              <OwnExitForm
                exit={exit}
                cancelled={cancelled}
                send={sendOwnExit}
                onSent={() => {
                  setCancelled(false)
                  reload()
                }}
              />
            )
          }
        </ResourceView>
      </div>
    </>
  )
}
