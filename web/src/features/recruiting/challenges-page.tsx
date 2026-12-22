import { BookOpenText, CaretRight, Code, LockKey, Plus, Trash } from '@phosphor-icons/react'
import { type FormEvent, type ReactNode, useCallback, useEffect, useId, useRef, useState } from 'react'
import { Link } from 'react-router'
import { BriefSummary, BriefText } from '../../../../candidate/src/brief.js'
import { ApiError } from '../../api/fetch-json.js'
import { interpolate, plural } from '../../i18n/format.js'
import { pageTitle } from '../../shell/page-header.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { Chip } from '../../ui/chip.js'
import { EmptyState } from '../../ui/empty-state.js'
import { FieldLabel, FieldNotes, useFieldIds } from '../../ui/field.js'
import { HelpTip } from '../../ui/help-tip.js'
import { Input, Textarea } from '../../ui/input.js'
import { ModelHead } from '../../ui/model-head.js'
import { StatusDot } from '../../ui/status-dot.js'
import { type Challenge, type ChallengeInput, codingLimits, type LiveAttempt } from './api/schemas.js'
import { ChallengeImportsView, useChallengePolling, useImportActions } from './challenge-imports.js'
import {
  type ChallengeErrors,
  type ChallengeForm,
  type ChallengeTextField,
  type CheckRow,
  challengeTextLimits,
  checkErrorKey,
  emptyChallengeForm,
  emptyCheck,
  emptyFile,
  type FileRow,
  fileErrorKey,
  formatDollars,
  validateChallenge,
} from './coding.js'
import { isOpenAttempt, liveRoomPath, liveStatus, minutesLeft } from './live.js'
import { messages } from './messages.js'
import { prepPath } from './prep-kit.js'
import { CardListBones, ExampleDataTag, LoadError, useRecruiting } from './recruiting-context.js'
import { useLoader } from './use-loader.js'

const text = messages.challenges
const form = text.form
const live = messages.live

export const challengesPath = '/assessments/coding'

export function Field({
  label,
  name,
  value,
  error,
  hint,
  multiline = false,
  code = false,
  rows = 3,
  maxLength,
  inputMode,
  onChange,
}: {
  label: string
  name: string
  value: string
  error?: string
  hint?: string
  multiline?: boolean
  code?: boolean
  rows?: number
  maxLength?: number
  inputMode?: 'numeric' | 'decimal'
  onChange: (value: string) => void
}) {
  const ids = useFieldIds({ label, hint, error })
  const common = {
    id: ids.controlId,
    name,
    value,
    maxLength,
    spellCheck: code ? false : undefined,
    'aria-describedby': ids.describedBy,
    'aria-invalid': error ? true : undefined,
  }
  return (
    <div className="e-field">
      <FieldLabel ids={ids} label={label} />
      {multiline ? (
        <Textarea
          {...common}
          className={code ? 'rc-scenario-textarea rc-code-input' : 'rc-scenario-textarea'}
          rows={rows}
          onChange={(event) => onChange(event.target.value)}
        />
      ) : (
        <Input
          {...common}
          className={code ? 'rc-code-input' : undefined}
          type="text"
          inputMode={inputMode}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
      <FieldNotes ids={ids} hint={hint} error={error} />
    </div>
  )
}

function FilesEditor({
  group,
  title,
  hint,
  rows,
  errors,
  onChange,
}: {
  group: 'starterFiles' | 'hiddenFiles'
  title: string
  hint: string
  rows: readonly FileRow[]
  errors: ChallengeErrors
  onChange: (rows: FileRow[]) => void
}) {
  const titleId = useId()
  const update = (index: number, patch: Partial<FileRow>) =>
    onChange(rows.map((row, at) => (at === index ? { ...row, ...patch } : row)))
  const minimum = group === 'starterFiles' ? 1 : 0
  return (
    <fieldset className="rc-coding-group" aria-labelledby={titleId}>
      <legend id={titleId} className="rc-coding-legend">
        {title}
      </legend>
      <p className="rc-box-note">{hint}</p>
      {errors[group] ? (
        <p className="rc-error" role="alert">
          {errors[group]}
        </p>
      ) : null}
      {rows.map((row, index) => (
        <div key={row.key} className="rc-coding-row">
          <div className="rc-coding-row-head">
            <b>{interpolate(form.fileLabel, { number: index + 1 })}</b>
            {rows.length > minimum ? (
              <Button
                size="sm"
                variant="quiet"
                aria-label={interpolate(form.removeFile, { number: index + 1 })}
                onClick={() => onChange(rows.filter((_, at) => at !== index))}
              >
                <Trash aria-hidden="true" />
              </Button>
            ) : null}
          </div>
          <Field
            label={form.fields.path}
            name={`${group}-${index}-path`}
            value={row.path}
            hint={form.hints.path}
            code
            maxLength={codingLimits.text.path}
            error={errors[fileErrorKey(group, index, 'path')]}
            onChange={(path) => update(index, { path })}
          />
          <Field
            label={form.fields.content}
            name={`${group}-${index}-content`}
            value={row.content}
            multiline
            code
            rows={6}
            error={errors[fileErrorKey(group, index, 'content')]}
            onChange={(content) => update(index, { content })}
          />
        </div>
      ))}
      {rows.length < codingLimits.files ? (
        <Button size="sm" onClick={() => onChange([...rows, emptyFile()])}>
          <Plus aria-hidden="true" />
          {form.addFile}
        </Button>
      ) : null}
    </fieldset>
  )
}

function ChecksEditor({
  rows,
  errors,
  onChange,
}: {
  rows: readonly CheckRow[]
  errors: ChallengeErrors
  onChange: (rows: CheckRow[]) => void
}) {
  const titleId = useId()
  const update = (index: number, patch: Partial<CheckRow>) =>
    onChange(rows.map((row, at) => (at === index ? { ...row, ...patch } : row)))
  return (
    <fieldset className="rc-coding-group" aria-labelledby={titleId}>
      <legend id={titleId} className="rc-coding-legend">
        {form.checks}
      </legend>
      <p className="rc-box-note">{form.checksHint}</p>
      {errors.checks ? (
        <p className="rc-error" role="alert">
          {errors.checks}
        </p>
      ) : null}
      {rows.map((row, index) => (
        <div key={row.key} className="rc-coding-row">
          <div className="rc-coding-row-head">
            <b>{interpolate(form.checkLabel, { number: index + 1 })}</b>
            {rows.length > 1 ? (
              <Button
                size="sm"
                variant="quiet"
                aria-label={interpolate(form.removeCheck, { number: index + 1 })}
                onClick={() => onChange(rows.filter((_, at) => at !== index))}
              >
                <Trash aria-hidden="true" />
              </Button>
            ) : null}
          </div>
          <div className="rc-scenario-grid">
            <Field
              label={form.fields.checkName}
              name={`check-${index}-name`}
              value={row.name}
              maxLength={codingLimits.text.checkName}
              error={errors[checkErrorKey(index, 'name')]}
              onChange={(name) => update(index, { name })}
            />
            <Field
              label={form.fields.checkCommand}
              name={`check-${index}-command`}
              value={row.command}
              code
              maxLength={codingLimits.text.command}
              error={errors[checkErrorKey(index, 'command')]}
              onChange={(command) => update(index, { command })}
            />
          </div>
        </div>
      ))}
      {rows.length < codingLimits.checks ? (
        <Button size="sm" onClick={() => onChange([...rows, emptyCheck()])}>
          <Plus aria-hidden="true" />
          {form.addCheck}
        </Button>
      ) : null}
    </fieldset>
  )
}

export function ChallengeFormView({
  onSave,
  onCancel,
}: {
  onSave: (input: ChallengeInput) => Promise<void>
  onCancel: () => void
}) {
  const titleId = useId()
  const [values, setValues] = useState<ChallengeForm>(emptyChallengeForm)
  const [errors, setErrors] = useState<ChallengeErrors>({})
  const [state, setState] = useState<'idle' | 'saving' | 'invalid' | 'failed'>('idle')
  const change = <Key extends keyof ChallengeForm>(field: Key, value: ChallengeForm[Key]) => {
    setValues((current) => ({ ...current, [field]: value }))
  }
  const textField = (field: ChallengeTextField, extra: Partial<Parameters<typeof Field>[0]> = {}) => (
    <Field
      label={form.fields[field]}
      name={field}
      value={values[field]}
      error={errors[field]}
      maxLength={
        field in challengeTextLimits
          ? challengeTextLimits[field as keyof typeof challengeTextLimits]
          : undefined
      }
      {...extra}
      onChange={(value) => {
        change(field, value)
        setErrors((current) => (current[field] ? { ...current, [field]: undefined } : current))
      }}
    />
  )

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const result = validateChallenge(values)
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

  const { minutes, budget } = codingLimits
  return (
    <form className="rc-box rc-scenario-form" aria-labelledby={titleId} onSubmit={submit} noValidate>
      <header className="rc-setup-head">
        <h2 id={titleId}>{form.title}</h2>
        <p className="rc-setup-sub">{form.sub}</p>
      </header>
      <div className="rc-scenario-grid">
        {textField('title')}
        {textField('model', { hint: form.hints.model, code: true })}
        {textField('durationMinutes', {
          hint: interpolate(form.hints.minutes, minutes),
          inputMode: 'numeric',
        })}
        {textField('budgetUsd', {
          hint: interpolate(form.hints.budget, {
            min: formatDollars(budget.min),
            max: formatDollars(budget.max),
          }),
          inputMode: 'decimal',
        })}
      </div>
      {textField('brief', { multiline: true, rows: 6 })}
      <FilesEditor
        group="starterFiles"
        title={form.starterFiles}
        hint={form.starterHint}
        rows={values.starterFiles}
        errors={errors}
        onChange={(rows) => change('starterFiles', rows)}
      />
      {textField('setupCommand', { hint: form.hints.setupCommand, code: true })}
      <ChecksEditor rows={values.checks} errors={errors} onChange={(rows) => change('checks', rows)} />
      <FilesEditor
        group="hiddenFiles"
        title={form.hiddenFiles}
        hint={form.hiddenHint}
        rows={values.hiddenFiles}
        errors={errors}
        onChange={(rows) => change('hiddenFiles', rows)}
      />
      {textField('rubric', { multiline: true, rows: 4, hint: form.hints.rubric })}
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

function Detail({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="rc-scenario-detail">
      <dt>{title}</dt>
      <dd>{children}</dd>
    </div>
  )
}

export function ChallengeCard({
  challenge,
  onArchive,
}: {
  challenge: Challenge
  onArchive: (id: string) => Promise<void>
}) {
  const [open, setOpen] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle')
  const detailsId = useId()
  const archive = () => {
    setState('busy')
    onArchive(challenge.id).catch(() => setState('failed'))
  }
  const rubric = challenge.rubric
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
  return (
    <li className="rc-card rc-scenario">
      <h3 className="rc-card-head">
        <Code aria-hidden="true" />
        <span className="rc-card-title">{challenge.title}</span>
      </h3>
      <p className="rc-scenario-tags">
        <Chip>{plural(challenge.durationMinutes, text.minutes)}</Chip>
        <Chip outlined>{interpolate(text.budget, { value: formatDollars(challenge.budgetUsd) })}</Chip>
        <Chip>{plural(challenge.starterFiles.length, text.files)}</Chip>
        <Chip>{plural(challenge.checks.length, text.checks)}</Chip>
      </p>
      <p className="rc-scenario-objective">
        <BriefSummary text={challenge.brief} />
      </p>
      {open ? (
        <dl id={detailsId} className="rc-scenario-details">
          <Detail title={text.brief}>
            <BriefText text={challenge.brief} titled />
          </Detail>
          <Detail title={text.model}>
            <code>{challenge.model}</code>
          </Detail>
          <Detail title={text.starterFiles}>
            <ul className="rc-coding-paths">
              {challenge.starterFiles.map((file) => (
                <li key={file.path}>
                  <code>{file.path}</code>
                </li>
              ))}
            </ul>
          </Detail>
          {challenge.setupCommand ? (
            <Detail title={text.setupCommand}>
              <code>{challenge.setupCommand}</code>
            </Detail>
          ) : null}
          <Detail title={text.checkList}>
            <ol>
              {challenge.checks.map((check) => (
                <li key={check.name}>
                  {check.name}
                  <code className="rc-coding-command">{check.command}</code>
                </li>
              ))}
            </ol>
          </Detail>
          {challenge.hiddenFiles.length > 0 ? (
            <Detail title={text.hiddenFiles}>
              <ul className="rc-coding-paths">
                {challenge.hiddenFiles.map((file) => (
                  <li key={file.path}>
                    <code>{file.path}</code>
                  </li>
                ))}
              </ul>
            </Detail>
          ) : null}
          {rubric.length > 0 ? (
            <Detail title={text.rubric}>
              <ul>
                {rubric.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </Detail>
          ) : null}
        </dl>
      ) : null}
      {confirming ? (
        <fieldset className="rc-confirm">
          <legend className="rc-confirm-text">
            {interpolate(text.confirmArchive, { title: challenge.title })}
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
      ) : (
        <div className="rc-scenario-actions">
          <Button
            size="sm"
            variant="quiet"
            aria-expanded={open}
            aria-controls={detailsId}
            onClick={() => setOpen(!open)}
          >
            {open ? text.hideDetails : text.details}
          </Button>
          <Button
            size="sm"
            variant="quiet"
            aria-label={interpolate(text.archiveFor, { title: challenge.title })}
            onClick={() => setConfirming(true)}
          >
            {text.archive}
          </Button>
        </div>
      )}
    </li>
  )
}

export function ChallengesView({
  challenges,
  onAdd,
  onArchive,
  initialAdding = false,
  live = null,
  imports = null,
}: {
  live?: ReactNode
  imports?: ReactNode
  challenges: readonly Challenge[]
  onAdd: (input: ChallengeInput) => Promise<void>
  onArchive: (id: string) => Promise<void>
  initialAdding?: boolean
}) {
  const [adding, setAdding] = useState(initialAdding)
  const [notice, setNotice] = useState('')
  return (
    <div className="e-body rc-scenarios">
      <ModelHead
        eyebrow={messages.writingLibrary.eyebrow}
        title={text.title}
        summary={`${plural(challenges.length, text.summary)}. ${text.intro}`}
        actions={
          <>
            <ButtonLink to={prepPath}>
              <BookOpenText aria-hidden="true" />
              {messages.prep.action}
            </ButtonLink>
            {adding ? null : (
              <Button variant="primary" onClick={() => setAdding(true)}>
                <Plus aria-hidden="true" />
                {text.add}
              </Button>
            )}
          </>
        }
      />
      {live}
      {imports}
      <p className="e-visually-hidden" role="status">
        {notice}
      </p>
      {adding ? (
        <ChallengeFormView
          onCancel={() => setAdding(false)}
          onSave={async (input) => {
            await onAdd(input)
            setAdding(false)
            setNotice(form.created)
          }}
        />
      ) : null}
      {challenges.length === 0 ? (
        adding ? null : (
          <EmptyState icon={Code} title={text.empty.title} text={text.empty.text} />
        )
      ) : (
        <ul className="rc-scenario-list">
          {challenges.map((challenge) => (
            <ChallengeCard
              key={challenge.id}
              challenge={challenge}
              onArchive={async (id) => {
                await onArchive(id)
                setNotice(text.archived)
              }}
            />
          ))}
        </ul>
      )}
    </div>
  )
}

const LIVE_POLL_MS = 10_000
const LIVE_CLOCK_MS = 15_000

function LiveMeta({ parts }: { parts: readonly string[] }) {
  return (
    <span className="rc-live-row-meta">
      {parts.map((part, index) => (
        <span key={part} className="rc-live-row-part">
          {index < parts.length - 1 ? `${part} ·` : part}
          {index < parts.length - 1 ? ' ' : null}
        </span>
      ))}
    </span>
  )
}

function LiveHeading({ titleId, attempts }: { titleId: string; attempts: readonly LiveAttempt[] | null }) {
  const practicing = attempts ? attempts.filter((attempt) => attempt.practice).length : 0
  const real = attempts ? attempts.length - practicing : 0
  return (
    <h2 id={titleId} className="rc-h">
      {live.listTitle}{' '}
      {attempts ? (
        <span className="rc-h-count e-muted e-num">
          {[plural(real, live.listCount), plural(practicing, live.practiceCount)].filter(Boolean).join(' · ')}
        </span>
      ) : null}
      <HelpTip label={live.listTitle} text={live.listHelp} />
    </h2>
  )
}

export function LiveNowList({ attempts, now }: { attempts: readonly LiveAttempt[]; now: Date }) {
  const titleId = useId()
  return (
    <section className="rc-live-now" aria-labelledby={titleId}>
      <LiveHeading titleId={titleId} attempts={attempts} />
      {attempts.length === 0 ? (
        <p className="e-muted">{live.listEmpty}</p>
      ) : (
        <ul className="rc-live-list">
          {attempts.map((attempt) => (
            <li key={attempt.id} className="rc-live-row">
              <StatusDot status={liveStatus(attempt, now)} />
              <div className="rc-live-row-who">
                <Link
                  className="rc-live-row-name"
                  to={liveRoomPath(attempt.id)}
                  aria-label={interpolate(live.openRoomFor, { name: attempt.candidateName })}
                >
                  {attempt.candidateName}
                </Link>
                <LiveMeta parts={[attempt.openingTitle, attempt.challengeTitle].filter(Boolean)} />
                {attempt.practice || attempt.aiCut || attempt.extraMinutes > 0 ? (
                  <span className="rc-live-row-tags">
                    {attempt.practice ? <Chip>{live.practice}</Chip> : null}
                    {attempt.aiCut ? <Chip outlined>{live.aiCut}</Chip> : null}
                    {attempt.extraMinutes > 0 ? (
                      <Chip outlined>{interpolate(live.extra, { minutes: attempt.extraMinutes })}</Chip>
                    ) : null}
                  </span>
                ) : null}
              </div>
              <span className="rc-live-row-time e-num">
                {isOpenAttempt(attempt)
                  ? plural(minutesLeft(attempt, now), live.left)
                  : live.status[attempt.status]}
              </span>
              <span className="rc-live-row-cost e-num">
                {interpolate(live.spent, {
                  spent: formatDollars(attempt.spentUsd),
                  budget: formatDollars(attempt.budgetUsd),
                })}
              </span>
              <ButtonLink size="sm" to={liveRoomPath(attempt.id)} tabIndex={-1} aria-hidden="true">
                {live.openRoom}
              </ButtonLink>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export function LiveNowLoading() {
  const titleId = useId()
  return (
    <section className="rc-live-now" aria-labelledby={titleId} aria-busy="true">
      <LiveHeading titleId={titleId} attempts={null} />
      <span className="rc-live-loading" role="status">
        <span className="e-visually-hidden">{messages.loading}</span>
        <i className="sk-bone rc-bone-live-line" aria-hidden="true" />
      </span>
    </section>
  )
}

export function LiveNowFailed({ onRetry }: { onRetry: () => void }) {
  const titleId = useId()
  return (
    <section className="rc-live-now" aria-labelledby={titleId}>
      <LiveHeading titleId={titleId} attempts={null} />
      <p className="rc-live-failed e-muted">
        {live.listFailed}
        <Button size="sm" onClick={onRetry}>
          {live.retry}
        </Button>
      </p>
    </section>
  )
}

function LiveNowSection() {
  const { client } = useRecruiting()
  const load = useCallback(() => client.listLiveAttempts(), [client])
  const { state, reload, replace } = useLoader(load)
  const [now, setNow] = useState(() => new Date())
  const ready = state.status === 'ready'
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), LIVE_CLOCK_MS)
    return () => clearInterval(timer)
  }, [])
  useEffect(() => {
    if (!ready) return
    let alive = true
    const timer = setInterval(() => {
      client.listLiveAttempts().then(
        (fresh) => {
          if (alive) {
            replace(fresh)
            setNow(new Date())
          }
        },
        () => undefined,
      )
    }, LIVE_POLL_MS)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [client, ready, replace])
  if (state.status === 'loading') return <LiveNowLoading />
  if (state.status === 'error') return <LiveNowFailed onRetry={reload} />
  return <LiveNowList attempts={state.data} now={now} />
}

function ChallengesHeader() {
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

export function ChallengesLink() {
  return (
    <ButtonLink to={challengesPath} size="sm" variant="tertiary">
      <Code aria-hidden="true" />
      {text.action}
    </ButtonLink>
  )
}

function ChallengeImports({
  challenges,
  upsert,
  refresh,
}: {
  challenges: readonly Challenge[]
  upsert: (challenge: Challenge) => void
  refresh: () => Promise<void>
}) {
  const { client } = useRecruiting()
  const actions = useImportActions({
    importChallenge: (file) => client.importChallenge(file),
    checkChallenge: (id) => client.checkChallenge(id),
    publishChallenge: (id) => client.publishChallenge(id),
    onChange: upsert,
    onRefresh: refresh,
  })
  useChallengePolling(challenges, refresh)
  return <ChallengeImportsView challenges={challenges} {...actions} />
}

export function ChallengesPage() {
  const { client } = useRecruiting()
  const load = useCallback(() => client.listChallenges('all'), [client])
  const { state, reload, replace } = useLoader(load)
  const current = useRef<Challenge[]>([])
  if (state.status === 'ready') current.current = state.data

  useEffect(() => {
    document.title = pageTitle(text.title)
  }, [])

  const upsert = useCallback(
    (challenge: Challenge) => {
      const list = current.current
      replace(
        list.some((item) => item.id === challenge.id)
          ? list.map((item) => (item.id === challenge.id ? challenge : item))
          : [...list, challenge],
      )
    },
    [replace],
  )
  const refresh = useCallback(async () => {
    replace(await client.listChallenges('all'))
  }, [client, replace])

  const body = () => {
    if (state.status === 'loading')
      return <CardListBones eyebrow={messages.writingLibrary.eyebrow} title={text.title} />
    if (state.status === 'error') {
      if (state.error instanceof ApiError && state.error.status === 403) {
        return (
          <div className="e-body">
            <EmptyState icon={LockKey} title={text.forbidden.title} text={text.forbidden.text} />
          </div>
        )
      }
      return <LoadError onRetry={reload} />
    }
    const all = state.data
    return (
      <ChallengesView
        live={<LiveNowSection />}
        imports={<ChallengeImports challenges={all} upsert={upsert} refresh={refresh} />}
        challenges={all.filter((challenge) => challenge.status === 'active')}
        onAdd={async (input) => {
          const created = await client.addChallenge(input)
          replace([...all, created])
        }}
        onArchive={async (id) => {
          await client.archiveChallenge(id)
          replace(all.filter((challenge) => challenge.id !== id))
        }}
      />
    )
  }

  return (
    <>
      <ChallengesHeader />
      <h1 className="e-visually-hidden">{text.title}</h1>
      {body()}
    </>
  )
}
