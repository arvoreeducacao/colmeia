import { Plus, Trash, Wrench } from '@phosphor-icons/react'
import { type FormEvent, useCallback, useEffect, useId, useState } from 'react'
import { interpolate, plural } from '../../i18n/format.js'
import { pageTitle } from '../../shell/page-header.js'
import { Button } from '../../ui/button.js'
import { Chip } from '../../ui/chip.js'
import { ConfirmPopover } from '../../ui/confirm-popover.js'
import { EmptyState } from '../../ui/empty-state.js'
import { ModelHead } from '../../ui/model-head.js'
import { RadioGroup } from '../../ui/radio-group.js'
import type { CallExerciseEntry, CallExerciseInput } from './api/schemas.js'
import {
  type CaseForm,
  caseField,
  type ExerciseErrors,
  type ExerciseForm,
  emptyCase,
  emptyExercise,
  exerciseLimits,
  validateExercise,
} from './call-exercises.js'
import { CallHeader, CallNav } from './call-nav.js'
import { Field } from './challenges-page.js'
import { messages } from './messages.js'
import { BoardLoading, LoadError, useRecruiting } from './recruiting-context.js'
import { useLoader } from './use-loader.js'

const text = messages.callExercises
const { form: copy } = text
type TextField = 'title' | 'objective' | 'instructions' | 'baseContent' | 'sectionTitle'

function CaseEditor({
  item,
  number,
  errors,
  onChange,
  onRemove,
}: {
  item: CaseForm
  number: number
  errors: ExerciseErrors
  onChange: (patch: Partial<CaseForm>) => void
  onRemove: (() => void) | null
}) {
  const props = (field: 'label' | 'history' | 'reference' | 'wrong') => ({
    label: copy.fields[field],
    name: caseField(item.key, field),
    value: item[field],
    error: errors[caseField(item.key, field)],
    maxLength: exerciseLimits[field],
    onChange: (value: string) => onChange({ [field]: value }),
  })
  return (
    <fieldset className="rc-exercise-case">
      <legend className="e-visually-hidden">{interpolate(copy.caseNumber, { number })}</legend>
      <div className="rc-coding-row-head">
        <b aria-hidden="true">{interpolate(copy.caseNumber, { number })}</b>
        {onRemove ? (
          <Button
            size="sm"
            variant="quiet"
            aria-label={interpolate(copy.removeCase, { number })}
            onClick={onRemove}
          >
            <Trash aria-hidden="true" />
          </Button>
        ) : null}
      </div>
      <div className="rc-scenario-grid">
        <Field {...props('label')} />
        <RadioGroup
          label={copy.fields.kind}
          look="pill"
          value={item.kind}
          options={(['target', 'control'] as const).map((value) => ({ value, label: text.kinds[value] }))}
          onChange={(kind) => onChange({ kind })}
        />
      </div>
      <Field {...props('history')} multiline rows={4} hint={copy.hints.history} />
      <div className="rc-scenario-grid">
        <Field {...props('reference')} multiline />
        {item.kind === 'target' ? <Field {...props('wrong')} multiline /> : null}
      </div>
    </fieldset>
  )
}

export function ExerciseFormView({
  onSave,
  onCancel,
}: {
  onSave: (input: CallExerciseInput) => Promise<void>
  onCancel: () => void
}) {
  const titleId = useId()
  const [values, setValues] = useState<ExerciseForm>(emptyExercise)
  const [errors, setErrors] = useState<ExerciseErrors>({})
  const [state, setState] = useState<'idle' | 'saving' | 'invalid' | 'failed'>('idle')
  const field = (name: TextField) => ({
    label: copy.fields[name],
    name,
    value: values[name],
    error: errors[name],
    maxLength: exerciseLimits[name],
    onChange: (value: string) => setValues((current) => ({ ...current, [name]: value })),
  })
  const setCases = (change: (cases: CaseForm[]) => CaseForm[]) =>
    setValues((current) => ({ ...current, cases: change(current.cases) }))

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const target = event.currentTarget as HTMLFormElement
    const result = validateExercise(values)
    setErrors(result.errors ?? {})
    if (result.errors) {
      setState('invalid')
      requestAnimationFrame(() => target.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus())
      return
    }
    setState('saving')
    onSave(result.input).catch(() => setState('failed'))
  }

  return (
    <form className="rc-box rc-scenario-form" aria-labelledby={titleId} onSubmit={submit} noValidate>
      <header className="rc-setup-head">
        <h2 id={titleId}>{copy.title}</h2>
        <p className="rc-setup-sub">{copy.sub}</p>
      </header>
      <Field {...field('title')} />
      <div className="rc-scenario-grid">
        <Field {...field('objective')} multiline />
        <Field {...field('instructions')} multiline />
      </div>
      <Field {...field('baseContent')} multiline rows={8} hint={copy.hints.baseContent} />
      <Field {...field('sectionTitle')} hint={copy.hints.sectionTitle} />
      <div className="rc-exercise-cases">
        <h3 className="rc-plan-heading">{copy.cases}</h3>
        <p className={errors.cases ? 'rc-error' : 'rc-plan-hint'}>{errors.cases ?? copy.casesHint}</p>
        {values.cases.map((item, index) => (
          <CaseEditor
            key={item.key}
            item={item}
            number={index + 1}
            errors={errors}
            onChange={(patch) =>
              setCases((cases) =>
                cases.map((entry) => (entry.key === item.key ? { ...entry, ...patch } : entry)),
              )
            }
            onRemove={
              values.cases.length > 2
                ? () => setCases((cases) => cases.filter((entry) => entry.key !== item.key))
                : null
            }
          />
        ))}
        {values.cases.length < exerciseLimits.cases ? (
          <div>
            <Button size="sm" onClick={() => setCases((cases) => [...cases, emptyCase('target')])}>
              <Plus aria-hidden="true" />
              {copy.addCase}
            </Button>
          </div>
        ) : null}
      </div>
      <div className="rc-guidance-actions">
        <Button type="submit" variant="primary" disabled={state === 'saving'}>
          {state === 'saving' ? copy.saving : copy.save}
        </Button>
        <Button disabled={state === 'saving'} onClick={onCancel}>
          {text.cancel}
        </Button>
        <p className={state === 'idle' || state === 'saving' ? 'rc-box-note' : 'rc-error'} role="status">
          {state === 'invalid' ? copy.invalid : state === 'failed' ? messages.actionFailed : ''}
        </p>
      </div>
    </form>
  )
}

function ExerciseCard({
  exercise,
  onRemove,
}: {
  exercise: CallExerciseEntry
  onRemove: () => Promise<void>
}) {
  const [open, setOpen] = useState(false)
  const [asking, setAsking] = useState(false)
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle')
  const detailsId = useId()
  return (
    <li className="rc-card rc-scenario">
      <h3 className="rc-card-head">
        <Wrench aria-hidden="true" />
        <span className="rc-card-title">{exercise.title}</span>
      </h3>
      <p className="rc-scenario-tags">
        <Chip>{plural(exercise.cases.length, text.cases)}</Chip>
      </p>
      <p className="rc-scenario-objective">{exercise.objective}</p>
      {open ? (
        <dl id={detailsId} className="rc-scenario-details">
          <div className="rc-scenario-detail">
            <dt>{text.base}</dt>
            <dd className="rc-exercise-base">{exercise.baseContent}</dd>
          </div>
          {exercise.cases.map((item) => (
            <div key={item.id} className="rc-scenario-detail">
              <dt>
                {item.label} · {text.kinds[item.kind]}
              </dt>
              <dd>
                {item.history.map((turn) => (
                  <p key={`${turn.speaker}-${turn.text}`}>
                    <b>{turn.speaker === 'ai' ? text.ai : text.school}</b> {turn.text}
                  </p>
                ))}
                <p>
                  <b>{text.ai}</b> {item.reference}
                </p>
                {item.wrong ? <p className="e-muted">{item.wrong}</p> : null}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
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
        <ConfirmPopover
          open={asking}
          onOpenChange={setAsking}
          title={interpolate(text.confirmRemove, { title: exercise.title })}
          text={text.removeNote}
          confirmLabel={text.confirm}
          cancelLabel={text.cancel}
          busy={state === 'busy'}
          error={state === 'failed' ? messages.actionFailed : null}
          onConfirm={() => {
            setState('busy')
            onRemove().catch(() => setState('failed'))
          }}
          trigger={
            <Button
              size="sm"
              variant="quiet"
              aria-label={interpolate(text.removeFor, { title: exercise.title })}
            >
              {text.remove}
            </Button>
          }
        />
      </div>
    </li>
  )
}

export function CallExercisesView({
  exercises,
  onAdd,
  onRemove,
  initialAdding = false,
}: {
  exercises: readonly CallExerciseEntry[]
  onAdd: (input: CallExerciseInput) => Promise<void>
  onRemove: (id: string) => Promise<void>
  initialAdding?: boolean
}) {
  const [adding, setAdding] = useState(initialAdding)
  const [notice, setNotice] = useState('')
  return (
    <div className="e-body rc-scenarios">
      <ModelHead
        eyebrow={messages.callBoard.nav.title}
        title={text.title}
        summary={`${plural(exercises.length, text.summary)}. ${text.intro}`}
        actions={
          adding ? null : (
            <Button variant="primary" onClick={() => setAdding(true)}>
              <Plus aria-hidden="true" />
              {text.add}
            </Button>
          )
        }
      />
      <CallNav place="exercises" />
      <p className="e-visually-hidden" role="status">
        {notice}
      </p>
      {adding ? (
        <ExerciseFormView
          onCancel={() => setAdding(false)}
          onSave={async (input) => {
            await onAdd(input)
            setAdding(false)
            setNotice(copy.created)
          }}
        />
      ) : null}
      {exercises.length > 0 ? (
        <ul className="rc-scenario-list">
          {exercises.map((exercise) => (
            <ExerciseCard
              key={exercise.id}
              exercise={exercise}
              onRemove={async () => {
                await onRemove(exercise.id)
                setNotice(text.removed)
              }}
            />
          ))}
        </ul>
      ) : adding ? null : (
        <EmptyState icon={Wrench} title={text.empty.title} text={text.empty.text} />
      )}
    </div>
  )
}

export function CallExercisesPage() {
  const { client } = useRecruiting()
  const load = useCallback(() => client.listCallExercises(), [client])
  const { state, reload, replace } = useLoader(load)

  useEffect(() => {
    document.title = pageTitle(text.title)
  }, [])

  return (
    <>
      <CallHeader place="exercises" />
      {state.status === 'loading' ? (
        <BoardLoading eyebrow={messages.callBoard.nav.title} title={text.title} shape="detail" tabs />
      ) : state.status === 'error' ? (
        <LoadError onRetry={reload} />
      ) : (
        <CallExercisesView
          exercises={state.data}
          onAdd={async (input) => replace([...state.data, await client.addCallExercise(input)])}
          onRemove={async (id) => {
            await client.removeCallExercise(id)
            replace(state.data.filter((exercise) => exercise.id !== id))
          }}
        />
      )}
    </>
  )
}
