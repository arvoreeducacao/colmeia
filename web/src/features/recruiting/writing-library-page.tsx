import { CaretRight, NotePencil, Plus } from '@phosphor-icons/react'
import { type FormEvent, useCallback, useEffect, useId, useState } from 'react'
import { Link } from 'react-router'
import { interpolate, plural } from '../../i18n/format.js'
import { useSession } from '../../session/session-context.js'
import { pageTitle } from '../../shell/page-header.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { FieldLabel, FieldNotes, useFieldIds } from '../../ui/field.js'
import { Input, Textarea } from '../../ui/input.js'
import { ModelHead } from '../../ui/model-head.js'
import { RadioGroup } from '../../ui/radio-group.js'
import { Select } from '../../ui/select.js'
import { type Status, StatusDot } from '../../ui/status-dot.js'
import {
  type WritingAssessment,
  type WritingAssessmentInput,
  writingAssessmentLimits,
} from './api/schemas.js'
import { formatNumber } from './format.js'
import { canWriteGuidance } from './guidance.js'
import { messages } from './messages.js'
import { BoardLoading, ExampleDataTag, LoadError, useRecruiting } from './recruiting-context.js'
import { useLoader } from './use-loader.js'
import {
  emptyWritingForm,
  validateWriting,
  type WritingErrors,
  type WritingField,
  type WritingForm,
  writingFormOf,
} from './writing-library.js'

const text = messages.writingLibrary
const form = text.form
const choice = messages.setup.writing

export const writingLibraryPath = '/assessments/writing'

const checkDot: Record<WritingAssessment['check'], Status> = {
  pending: 'idle',
  passed: 'ok',
  reference_failed: 'warn',
  weak_passed: 'warn',
}

const fieldMax: Partial<Record<WritingField, number>> = {
  title: writingAssessmentLimits.title,
  case: writingAssessmentLimits.case,
}

function TextField({
  field,
  values,
  errors,
  multiline = false,
  rows = 4,
  hint,
  numeric,
  onChange,
}: {
  field: WritingField
  values: WritingForm
  errors: WritingErrors
  multiline?: boolean
  rows?: number
  hint?: string
  numeric?: { min: number; max: number }
  onChange: (field: WritingField, value: string) => void
}) {
  const error = errors[field]
  const label = form.fields[field]
  const ids = useFieldIds({ label, hint, error })
  const common = {
    id: ids.controlId,
    name: field,
    value: values[field],
    'aria-describedby': ids.describedBy,
    'aria-invalid': error ? true : undefined,
  }
  return (
    <div className="e-field">
      <FieldLabel ids={ids} label={label} />
      {multiline ? (
        <Textarea
          {...common}
          className="rc-scenario-textarea"
          rows={rows}
          maxLength={fieldMax[field]}
          onChange={(event) => onChange(field, event.target.value)}
        />
      ) : (
        <Input
          {...common}
          type={numeric ? 'number' : 'text'}
          inputMode={numeric ? 'numeric' : undefined}
          min={numeric?.min}
          max={numeric?.max}
          maxLength={fieldMax[field]}
          onChange={(event) => onChange(field, event.target.value)}
        />
      )}
      <FieldNotes ids={ids} hint={hint} error={error} />
    </div>
  )
}

export function WritingFormView({
  entry = null,
  onSave,
  onCancel,
}: {
  entry?: WritingAssessment | null
  onSave: (input: WritingAssessmentInput) => Promise<void>
  onCancel: () => void
}) {
  const titleId = useId()
  const [values, setValues] = useState<WritingForm>(entry ? writingFormOf(entry) : emptyWritingForm)
  const [errors, setErrors] = useState<WritingErrors>({})
  const [state, setState] = useState<'idle' | 'saving' | 'invalid' | 'failed'>('idle')
  const change = (field: WritingField, value: string) => {
    setValues((current) => ({ ...current, [field]: value }))
    setErrors((current) => (current[field] ? { ...current, [field]: undefined } : current))
  }
  const props = { values, errors, onChange: change }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const result = validateWriting(values)
    if (result.errors) {
      const target = event.currentTarget as HTMLFormElement
      setErrors(result.errors)
      setState('invalid')
      requestAnimationFrame(() => target.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus())
      return
    }
    setState('saving')
    onSave(result.input).then(
      () => setState('idle'),
      () => setState('failed'),
    )
  }

  return (
    <form className="rc-writing-form" aria-labelledby={titleId} onSubmit={submit} noValidate>
      <div id={titleId}>
        <ModelHead
          eyebrow={text.eyebrow}
          title={entry ? form.editTitle : form.newTitle}
          summary={entry ? `${form.sub} ${form.editNote}` : form.sub}
        />
      </div>
      <TextField field="title" {...props} />
      <TextField field="case" multiline rows={5} {...props} />
      <TextField
        field="rubric"
        multiline
        hint={interpolate(form.hints.rubric, { max: writingAssessmentLimits.criteria })}
        {...props}
      />
      <div className="rc-writing-short">
        <TextField
          field="timeLimitMinutes"
          numeric={writingAssessmentLimits.minutes}
          hint={interpolate(form.hints.range, writingAssessmentLimits.minutes)}
          {...props}
        />
        <TextField
          field="maxChars"
          numeric={writingAssessmentLimits.chars}
          hint={interpolate(form.hints.range, {
            min: formatNumber(writingAssessmentLimits.chars.min),
            max: formatNumber(writingAssessmentLimits.chars.max),
          })}
          {...props}
        />
      </div>
      <p className="e-field-hint rc-writing-hint">{form.check}</p>
      <div className="rc-guidance-actions">
        <Button type="submit" variant="primary" disabled={state === 'saving'}>
          {state === 'saving' ? form.saving : form.save}
        </Button>
        <Button disabled={state === 'saving'} onClick={onCancel}>
          {form.cancel}
        </Button>
        <p className={state === 'idle' || state === 'saving' ? 'rc-box-note' : 'rc-error'} role="status">
          {state === 'invalid' ? form.invalid : state === 'failed' ? messages.actionFailed : ''}
        </p>
      </div>
    </form>
  )
}

export function CheckLine({ check }: { check: WritingAssessment['check'] }) {
  return (
    <span className="rc-check-status">
      <StatusDot status={checkDot[check]} />
      {text.checks[check]}
    </span>
  )
}

export function writingLibrarySummary(entries: readonly Pick<WritingAssessment, 'check'>[]): string {
  const needs = entries.filter((entry) => checkDot[entry.check] === 'warn').length
  const total = plural(entries.length, text.summary.total)
  return needs === 0 ? `${total}.` : `${total}, ${plural(needs, text.summary.needs)}.`
}

export function writingSummary(entry: Pick<WritingAssessment, 'timeLimitMinutes' | 'maxChars'>): string {
  return `${plural(entry.timeLimitMinutes, text.minutes)} · ${interpolate(text.chars, {
    count: formatNumber(entry.maxChars),
  })}`
}

export function WritingCard({
  entry,
  canEdit,
  onEdit,
  onArchive,
}: {
  entry: WritingAssessment
  canEdit: boolean
  onEdit: (entry: WritingAssessment) => void
  onArchive: (id: string) => Promise<void>
}) {
  const [open, setOpen] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle')
  const detailsId = useId()
  const archive = () => {
    setState('busy')
    onArchive(entry.id).catch(() => setState('failed'))
  }
  return (
    <li className="rc-writing-row">
      <div className="rc-writing-main">
        <h3 className="rc-writing-title">{entry.title}</h3>
        <p className="rc-writing-facts">
          <span className="e-num">{writingSummary(entry)}</span>
          <CheckLine check={entry.check} />
        </p>
        <p className="rc-writing-case">{entry.case}</p>
        <p className="rc-writing-used">
          {plural(entry.openings.length, text.usedIn)}
          {entry.openings.length > 0 ? `: ${entry.openings.map((opening) => opening.title).join(', ')}` : ''}
        </p>
        {open ? (
          <div id={detailsId} className="rc-writing-details">
            <p className="rc-writing-check-detail">
              <StatusDot status={checkDot[entry.check]} />
              {text.checkDetails[entry.check]}
            </p>
            <h4>{text.criteria}</h4>
            <ol>
              {entry.rubric.map((criterion) => (
                <li key={criterion}>{criterion}</li>
              ))}
            </ol>
          </div>
        ) : null}
        {confirming ? (
          <fieldset className="rc-confirm">
            <legend className="rc-confirm-text">
              {interpolate(text.confirmArchive, { title: entry.title })}
            </legend>
            <Button size="sm" variant="primary" disabled={state === 'busy'} onClick={archive}>
              {text.confirm}
            </Button>
            <Button size="sm" disabled={state === 'busy'} onClick={() => setConfirming(false)}>
              {text.cancel}
            </Button>
            {state === 'failed' ? (
              <p className="rc-error" role="alert">
                {messages.actionFailed}
              </p>
            ) : null}
          </fieldset>
        ) : null}
      </div>
      {confirming ? null : (
        <div className="rc-writing-actions">
          <Button
            size="sm"
            variant="tertiary"
            aria-expanded={open}
            aria-controls={detailsId}
            onClick={() => setOpen(!open)}
          >
            {open ? text.hideDetails : text.details}
          </Button>
          {canEdit ? (
            <>
              <Button
                size="sm"
                variant="tertiary"
                aria-label={interpolate(text.editFor, { title: entry.title })}
                onClick={() => onEdit(entry)}
              >
                {text.edit}
              </Button>
              <Button
                size="sm"
                variant="tertiary"
                aria-label={interpolate(text.archiveFor, { title: entry.title })}
                onClick={() => setConfirming(true)}
              >
                {text.archive}
              </Button>
            </>
          ) : null}
        </div>
      )}
    </li>
  )
}

type Editing = { kind: 'new' } | { kind: 'edit'; entry: WritingAssessment } | null

export function WritingLibraryView({
  entries,
  canEdit,
  onAdd,
  onUpdate,
  onArchive,
  initialEditing = null,
}: {
  entries: readonly WritingAssessment[]
  canEdit: boolean
  onAdd: (input: WritingAssessmentInput) => Promise<void>
  onUpdate: (id: string, input: WritingAssessmentInput) => Promise<void>
  onArchive: (id: string) => Promise<void>
  initialEditing?: Editing
}) {
  const [editing, setEditing] = useState<Editing>(initialEditing)
  const [notice, setNotice] = useState('')
  return (
    <div className="e-body">
      <div className="e-model rc-writing">
        {editing ? null : (
          <ModelHead
            eyebrow={text.eyebrow}
            title={text.title}
            summary={
              entries.length > 0
                ? writingLibrarySummary(entries)
                : canEdit
                  ? text.intro
                  : `${text.intro} ${text.readOnly}`
            }
            actions={
              canEdit ? (
                <Button variant="primary" onClick={() => setEditing({ kind: 'new' })}>
                  <Plus aria-hidden="true" />
                  {text.add}
                </Button>
              ) : null
            }
          />
        )}
        {editing === null && entries.length > 0 ? (
          <p className="rc-writing-intro">{canEdit ? text.intro : `${text.intro} ${text.readOnly}`}</p>
        ) : null}
        <p className="e-visually-hidden" role="status">
          {notice}
        </p>
        {editing ? (
          <WritingFormView
            key={editing.kind === 'edit' ? editing.entry.id : 'new'}
            entry={editing.kind === 'edit' ? editing.entry : null}
            onCancel={() => setEditing(null)}
            onSave={async (input) => {
              if (editing.kind === 'edit') await onUpdate(editing.entry.id, input)
              else await onAdd(input)
              setNotice(editing.kind === 'edit' ? form.updated : form.created)
              setEditing(null)
            }}
          />
        ) : null}
        {editing ? null : entries.length === 0 ? (
          <EmptyState icon={NotePencil} title={text.empty.title} text={text.empty.text} />
        ) : (
          <ul className="rc-writing-list">
            {entries.map((entry) => (
              <WritingCard
                key={entry.id}
                entry={entry}
                canEdit={canEdit}
                onEdit={(chosen) => setEditing({ kind: 'edit', entry: chosen })}
                onArchive={async (id) => {
                  await onArchive(id)
                  setNotice(text.archived)
                }}
              />
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

function WritingLibraryHeader() {
  return (
    <header className="e-top">
      <nav aria-label={messages.opening.breadcrumb} className="rc-crumb">
        <Link className="rc-crumb-link" to="/assessments">
          {messages.assessments.title}
        </Link>
        <CaretRight aria-hidden="true" />
        <span aria-current="page">{text.title}</span>
      </nav>
      <ExampleDataTag />
    </header>
  )
}

export function WritingLibraryLink() {
  return (
    <ButtonLink to={writingLibraryPath} size="sm" variant="tertiary">
      <NotePencil aria-hidden="true" />
      {text.action}
    </ButtonLink>
  )
}

export function WritingLibraryPage() {
  const { client } = useRecruiting()
  const canEdit = canWriteGuidance(useSession().roles)
  const load = useCallback(() => client.listWritingAssessments(), [client])
  const { state, reload, replace } = useLoader(load)

  useEffect(() => {
    document.title = pageTitle(text.title)
  }, [])

  const body = () => {
    if (state.status === 'loading')
      return <BoardLoading eyebrow={messages.writingLibrary.eyebrow} title={text.title} shape="detail" />
    if (state.status === 'error') return <LoadError onRetry={reload} />
    const entries = state.data
    return (
      <WritingLibraryView
        entries={entries}
        canEdit={canEdit}
        onAdd={async (input) => {
          const created = await client.addWritingAssessment(input)
          replace([created, ...entries])
        }}
        onUpdate={async (id, input) => {
          const updated = await client.updateWritingAssessment(id, input)
          replace(entries.map((entry) => (entry.id === id ? updated : entry)))
        }}
        onArchive={async (id) => {
          await client.archiveWritingAssessment(id)
          replace(entries.filter((entry) => entry.id !== id))
        }}
      />
    )
  }

  return (
    <>
      <WritingLibraryHeader />
      <h1 className="e-visually-hidden">{text.title}</h1>
      {body()}
    </>
  )
}

export function WritingChoiceView({
  current,
  entries,
  busy,
  failed = false,
  onChange,
}: {
  current: string | null
  entries: readonly WritingAssessment[]
  busy: boolean
  failed?: boolean
  onChange: (assessmentId: string | null) => void
}) {
  const titleId = useId()
  const [mode, setMode] = useState<'agent' | 'library'>(current ? 'library' : 'agent')
  useEffect(() => {
    setMode(current ? 'library' : 'agent')
  }, [current])
  const chosen = entries.find((entry) => entry.id === current) ?? null
  return (
    <section className="rc-setup-section" aria-labelledby={titleId}>
      <header className="rc-setup-head">
        <h2 id={titleId}>{choice.title}</h2>
        <p className="rc-setup-sub">{choice.sub}</p>
      </header>
      <RadioGroup
        label={choice.label}
        hideLabel
        className="rc-feedback-channels"
        value={mode}
        disabled={busy}
        options={[
          {
            value: 'agent',
            label: (
              <span className="rc-feedback-channel">
                <b className="rc-feedback-channel-name">{choice.agent}</b>
                <small className="rc-feedback-channel-hint">{choice.agentHint}</small>
              </span>
            ),
          },
          {
            value: 'library',
            disabled: entries.length === 0 && !current,
            label: (
              <span className="rc-feedback-channel">
                <b className="rc-feedback-channel-name">{choice.library}</b>
                <small className="rc-feedback-channel-hint">
                  {entries.length === 0 && !current ? choice.empty : choice.libraryHint}
                </small>
              </span>
            ),
          },
        ]}
        onChange={(next) => {
          setMode(next)
          if (next === 'agent' && current) onChange(null)
        }}
      />
      {mode === 'library' ? (
        <div className="rc-writing-pick">
          <Select
            label={choice.pick}
            placeholder={choice.pickPlaceholder}
            value={current}
            disabled={busy}
            options={entries.map((entry) => ({ value: entry.id, label: entry.title }))}
            onChange={(id) => {
              if (id !== current) onChange(id)
            }}
          />
          {chosen ? (
            <div className="rc-writing-preview">
              <p className="rc-writing-facts">
                <span className="e-num">{writingSummary(chosen)}</span>
                <CheckLine check={chosen.check} />
              </p>
              <p className="rc-writing-case">{chosen.case}</p>
            </div>
          ) : null}
        </div>
      ) : null}
      {failed ? (
        <p className="rc-error" role="alert">
          {choice.loadFailed}
        </p>
      ) : null}
      <p className="rc-setup-sub">
        <Link className="rc-crumb-link" to={writingLibraryPath}>
          {choice.manage}
        </Link>
      </p>
    </section>
  )
}

export function WritingChoice({
  current,
  busy,
  onChange,
}: {
  current: string | null
  busy: boolean
  onChange: (assessmentId: string | null) => void
}) {
  const { client } = useRecruiting()
  const load = useCallback(() => client.listWritingAssessments(), [client])
  const { state } = useLoader(load)
  const entries = state.status === 'ready' ? state.data : []
  return (
    <WritingChoiceView
      current={current}
      entries={entries}
      busy={busy || state.status === 'loading'}
      failed={state.status === 'error'}
      onChange={onChange}
    />
  )
}
