import { ArrowSquareOut, CaretRight, LockKey, Plus, X } from '@phosphor-icons/react'
import {
  type ClipboardEvent,
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { Link, useBlocker, useParams } from 'react-router'
import { ApiError } from '../../api/fetch-json.js'
import { interpolate } from '../../i18n/format.js'
import { useSession } from '../../session/session-context.js'
import { pageTitle } from '../../shell/page-header.js'
import { AlertDialog } from '../../ui/alert-dialog.js'
import { useAutoGrow } from '../../ui/auto-grow.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { FieldNotes, useFieldIds } from '../../ui/field.js'
import type { OpeningText, OpeningTextDetail } from './api/schemas.js'
import { formatPay } from './format.js'
import { messages } from './messages.js'
import { workplaceOf } from './opening-request.js'
import {
  errorsOf,
  formOf,
  type ItemRow,
  itemRow,
  type ListName,
  listNames,
  pastedLines,
  pasteInto,
  type RowsChange,
  removeRow,
  sameText,
  splitRow,
  type TextErrors,
  type TextField,
  type TextForm,
  textOf,
} from './opening-text.js'
import { ExampleDataTag, LoadError, useRecruiting } from './recruiting-context.js'
import { canReviewRejections } from './rejections-page.js'
import { useLoader } from './use-loader.js'

const text = messages.openingText

export const openingTextPath = (openingId: string) => `/openings/${openingId}/text`

type SaveState = 'idle' | 'saving' | 'saved' | 'invalid' | 'failed'
type Removed = { list: ListName; index: number; row: ItemRow }

const errorText = (errors: TextErrors, field: TextField) => {
  const code = errors[field]
  return code ? text.errors[field][code] : undefined
}

export function isEditable(opening: OpeningTextDetail): boolean {
  return opening.draft !== null && ['awaiting_approval', 'changes_requested', 'open'].includes(opening.status)
}

function Prose({
  field,
  label,
  value,
  error,
  autoFocus = false,
  singleLine = false,
  onChange,
}: {
  field: 'title' | 'summary'
  label: string
  value: string
  error?: string
  autoFocus?: boolean
  singleLine?: boolean
  onChange: (value: string) => void
}) {
  const ids = useFieldIds({ error })
  const ref = useAutoGrow(value)
  useEffect(() => {
    if (!autoFocus || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return
    const element = ref.current
    element?.focus({ preventScroll: true })
    element?.setSelectionRange(element.value.length, element.value.length)
  }, [autoFocus, ref])
  return (
    <div className={`rc-text-field is-${field}`}>
      <textarea
        ref={ref}
        id={ids.controlId}
        className="rc-text-input"
        rows={1}
        name={field}
        aria-label={label}
        aria-invalid={error ? true : undefined}
        aria-describedby={ids.describedBy}
        value={value}
        onChange={(event) =>
          onChange(singleLine ? event.target.value.replace(/\s*\n\s*/g, ' ') : event.target.value)
        }
        onKeyDown={(event) => {
          if (singleLine && event.key === 'Enter') event.preventDefault()
        }}
      />
      <FieldNotes ids={ids} error={error} />
    </div>
  )
}

function Item({
  row,
  label,
  removeLabel,
  invalid,
  describedBy,
  onChange,
  onKeyDown,
  onPaste,
  onRemove,
}: {
  row: ItemRow
  label: string
  removeLabel: string
  invalid: boolean
  describedBy?: string
  onChange: (value: string) => void
  onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => void
  onPaste: (event: ClipboardEvent<HTMLTextAreaElement>) => void
  onRemove: () => void
}) {
  const ref = useAutoGrow(row.value)
  return (
    <li className="rc-text-item">
      <textarea
        ref={ref}
        className="rc-text-input"
        rows={1}
        data-item={row.key}
        aria-label={label}
        aria-invalid={invalid ? true : undefined}
        aria-describedby={describedBy}
        value={row.value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
      />
      <Button
        size="sm"
        variant="quiet"
        className="rc-text-remove"
        aria-label={removeLabel}
        onClick={onRemove}
      >
        <X aria-hidden="true" />
      </Button>
    </li>
  )
}

function Items({
  list,
  rows,
  error,
  onChange,
  onRemoved,
}: {
  list: ListName
  rows: readonly ItemRow[]
  error?: string
  onChange: (rows: ItemRow[]) => void
  onRemoved: (removed: Removed) => void
}) {
  const titleId = useId()
  const ids = useFieldIds({ error })
  const root = useRef<HTMLElement>(null)
  const focus = useRef<RowsChange['focus']>(null)
  const { heading, item, remove } = text.lists[list]

  useLayoutEffect(() => {
    const target = focus.current
    if (!target || rows.length === 0) return
    focus.current = null
    const element = root.current?.querySelector<HTMLTextAreaElement>(`[data-item="${target.key}"]`)
    element?.focus()
    element?.setSelectionRange(target.caret, target.caret)
  }, [rows])

  const apply = (change: RowsChange) => {
    focus.current = change.focus
    onChange(change.rows)
  }
  const add = () => {
    const row = itemRow()
    apply({ rows: [...rows, row], focus: { key: row.key, caret: 0 } })
  }
  return (
    <section ref={root} className="rc-text-list" aria-labelledby={titleId}>
      <h2 id={titleId} className="rc-text-h">
        {heading}
      </h2>
      <ul>
        {rows.map((row, index) => (
          <Item
            key={row.key}
            row={row}
            label={interpolate(item, { number: index + 1 })}
            removeLabel={interpolate(remove, { number: index + 1 })}
            invalid={Boolean(error)}
            describedBy={ids.describedBy}
            onChange={(value) => onChange(rows.map((each, at) => (at === index ? { ...each, value } : each)))}
            onKeyDown={(event) => {
              const { selectionStart, selectionEnd } = event.currentTarget
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                event.preventDefault()
                if (row.value.trim()) apply(splitRow(rows, index, selectionStart, selectionEnd))
              } else if (event.key === 'Backspace' && !row.value && rows.length > 1) {
                event.preventDefault()
                apply(removeRow(rows, index))
              }
            }}
            onPaste={(event) => {
              const lines = pastedLines(event.clipboardData.getData('text/plain'))
              if (lines.length < 2) return
              event.preventDefault()
              const { selectionStart, selectionEnd } = event.currentTarget
              apply(pasteInto(rows, index, selectionStart, selectionEnd, lines))
            }}
            onRemove={() => {
              const change = removeRow(rows, index)
              apply(change)
              if (!change.focus) root.current?.querySelector<HTMLElement>('[data-add]')?.focus()
              if (row.value.trim()) onRemoved({ list, index, row })
            }}
          />
        ))}
      </ul>
      <FieldNotes ids={ids} error={error} />
      <Button size="sm" variant="quiet" className="rc-text-add" data-add={list} onClick={add}>
        <Plus aria-hidden="true" />
        {text.add}
      </Button>
    </section>
  )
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

export function OpeningTextView({
  opening,
  draft,
  onSave,
}: {
  opening: OpeningTextDetail
  draft: NonNullable<OpeningTextDetail['draft']>
  onSave: (text: OpeningText) => Promise<unknown>
}) {
  const live = opening.status === 'open'
  const [saved, setSaved] = useState<OpeningText>(draft)
  const [form, setForm] = useState<TextForm>(() => formOf(draft))
  const [errors, setErrors] = useState<TextErrors>({})
  const [state, setState] = useState<SaveState>('idle')
  const [removed, setRemoved] = useState<Removed | null>(null)
  const root = useRef<HTMLFormElement>(null)
  const current = textOf(form)
  const dirty = !sameText(current, saved)
  const blocker = useBlocker(dirty)

  useEffect(() => {
    if (!dirty) return
    const onLeave = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', onLeave)
    return () => window.removeEventListener('beforeunload', onLeave)
  }, [dirty])

  const edit = (patch: Partial<TextForm>) => {
    setForm((before) => ({ ...before, ...patch }))
    setErrors((before) => {
      const next = { ...before }
      for (const field of Object.keys(patch) as TextField[]) delete next[field]
      return next
    })
    setRemoved(null)
    if (state !== 'saving') setState('idle')
  }

  const save = () => {
    const found = errorsOf(current)
    setErrors(found)
    setRemoved(null)
    if (Object.keys(found).length > 0) {
      setState('invalid')
      const [first] = Object.keys(found)
      requestAnimationFrame(() =>
        (
          root.current?.querySelector<HTMLElement>('[aria-invalid="true"]') ??
          root.current?.querySelector<HTMLElement>(`[data-add="${first}"]`)
        )?.focus(),
      )
      return
    }
    setState('saving')
    onSave(current).then(
      () => {
        setSaved(current)
        setState('saved')
      },
      () => setState('failed'),
    )
  }

  const undo = () => {
    if (!removed) return
    const rows = [...form[removed.list]]
    rows.splice(removed.index, 0, removed.row)
    edit({ [removed.list]: rows })
    requestAnimationFrame(() =>
      root.current?.querySelector<HTMLElement>(`[data-item="${removed.row.key}"]`)?.focus(),
    )
  }

  const words = live ? text.live : text.waiting
  const status =
    state === 'saving'
      ? words.saving
      : state === 'failed'
        ? words.failed
        : state === 'invalid'
          ? text.invalid
          : dirty
            ? text.unsaved
            : state === 'saved'
              ? words.saved
              : null
  const facts = [
    draft.teamName,
    workplaceOf(draft.workplace),
    draft.contract ? messages.openingRequest.contract[draft.contract] : null,
    draft.pay ? formatPay(draft.pay) : null,
  ].filter(Boolean)

  return (
    <form
      ref={root}
      className="rc-text"
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        save()
      }}
    >
      <Top openingId={opening.id} title={saved.title}>
        <p
          className={state === 'failed' || state === 'invalid' ? 'rc-text-status is-error' : 'rc-text-status'}
          role={state === 'failed' ? 'alert' : 'status'}
        >
          {removed ? (
            <>
              {text.removed}
              <button type="button" className="rc-undo rc-text-undo" onClick={undo}>
                {messages.opening.undo}
              </button>
            </>
          ) : (
            status
          )}
        </p>
        {live && opening.slug ? (
          <a
            className="e-btn e-btn-default"
            href={`/careers/${opening.slug}`}
            target="_blank"
            rel="noreferrer"
          >
            <ArrowSquareOut aria-hidden="true" />
            {messages.opening.publicPage}
          </a>
        ) : null}
        <Button type="submit" variant="primary" disabled={!dirty || state === 'saving'}>
          {words.save}
        </Button>
      </Top>
      <div className="e-body rc-text-body">
        <article className="rc-text-page">
          <h1 className="e-visually-hidden">{text.title}</h1>
          <Prose
            field="title"
            label={text.fields.title}
            value={form.title}
            error={errorText(errors, 'title')}
            singleLine
            onChange={(title) => edit({ title })}
          />
          <p className="rc-text-facts">{facts.join(' · ')}</p>
          <Prose
            field="summary"
            label={text.fields.summary}
            value={form.summary}
            error={errorText(errors, 'summary')}
            autoFocus
            onChange={(summary) => edit({ summary })}
          />
          {listNames.map((list) => (
            <Items
              key={list}
              list={list}
              rows={form[list]}
              error={errorText(errors, list)}
              onChange={(rows) => edit({ [list]: rows })}
              onRemoved={setRemoved}
            />
          ))}
        </article>
      </div>
      <AlertDialog
        open={blocker.state === 'blocked'}
        onOpenChange={(open) => {
          if (!open) blocker.reset?.()
        }}
        title={text.leave.title}
        text={live ? text.leave.live : text.leave.waiting}
        confirmLabel={text.leave.confirm}
        cancelLabel={text.leave.cancel}
        onConfirm={() => blocker.proceed?.()}
      />
    </form>
  )
}

const loadingItems = ['first', 'second', 'third'] as const

function OpeningTextLoading({ openingId }: { openingId: string }) {
  return (
    <>
      <Top openingId={openingId} title={null} />
      <div className="e-body rc-text-body" role="status" aria-busy="true">
        <span className="e-visually-hidden">{messages.loading}</span>
        <div className="rc-text-page rc-text-loading" aria-hidden="true">
          <i className="sk-bone is-title" />
          <i className="sk-bone is-facts" />
          <i className="sk-bone is-summary" />
          {listNames.map((list) => (
            <span key={list}>
              <b className="rc-text-h">{text.lists[list].heading}</b>
              {loadingItems.map((item) => (
                <i key={item} className="sk-bone is-item" />
              ))}
            </span>
          ))}
        </div>
      </div>
    </>
  )
}

export function OpeningTextPage() {
  const { openingId = '' } = useParams()
  const { client } = useRecruiting()
  const { roles } = useSession()
  const allowed = canReviewRejections(roles)
  const load = useCallback(() => client.getOpeningText(openingId), [client, openingId])
  const { state, reload } = useLoader(load)

  useEffect(() => {
    document.title = pageTitle(text.title)
  }, [])

  if (state.status === 'loading') return <OpeningTextLoading openingId={openingId} />
  const missing = state.status === 'error' && state.error instanceof ApiError && state.error.status === 404
  if (state.status === 'error' && !missing) return <LoadError onRetry={reload} />
  const opening = state.status === 'ready' ? state.data : null
  if (!allowed || !opening?.draft || !isEditable(opening)) {
    const reason = !allowed ? text.forbidden : missing ? messages.opening.notFound : text.closed
    return (
      <>
        <Top openingId={openingId} title={opening?.title ?? null} />
        <div className="e-body">
          <EmptyState
            icon={LockKey}
            title={reason.title}
            text={reason.text}
            action={
              <ButtonLink to={opening ? `/openings/${openingId}` : '/openings'}>
                {opening ? text.back : messages.opening.backToOpenings}
              </ButtonLink>
            }
          />
        </div>
      </>
    )
  }
  return (
    <OpeningTextView
      key={opening.id}
      opening={opening}
      draft={opening.draft}
      onSave={(next) => client.saveOpeningText(openingId, next)}
    />
  )
}
