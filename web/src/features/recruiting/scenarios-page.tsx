import { CaretRight, LockKey, Phone, Plus } from '@phosphor-icons/react'
import { type FormEvent, useCallback, useEffect, useId, useState } from 'react'
import { Link } from 'react-router'
import { ApiError } from '../../api/fetch-json.js'
import { interpolate, plural } from '../../i18n/format.js'
import { pageTitle } from '../../shell/page-header.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { Chip } from '../../ui/chip.js'
import { EmptyState } from '../../ui/empty-state.js'
import { FieldLabel, FieldNotes, useFieldIds } from '../../ui/field.js'
import { Input, Textarea } from '../../ui/input.js'
import { ModelHead } from '../../ui/model-head.js'
import { RadioGroup } from '../../ui/radio-group.js'
import { Select } from '../../ui/select.js'
import {
  type Scenario,
  type ScenarioInput,
  scenarioDifficulties,
  scenarioKinds,
  scenarioLimits,
} from './api/schemas.js'
import { messages } from './messages.js'
import { CardListBones, ExampleDataTag, LoadError, useRecruiting } from './recruiting-context.js'
import {
  emptyScenarioForm,
  lineLimits,
  type ScenarioErrors,
  type ScenarioField,
  type ScenarioForm,
  textLimits,
  validateScenario,
} from './scenarios.js'
import { useLoader } from './use-loader.js'

const text = messages.scenarios
const form = text.form

export const scenariosPath = '/assessments/sales-call'

function TextField({
  field,
  values,
  errors,
  multiline = false,
  rows = 3,
  hint,
  type = 'text',
  onChange,
}: {
  field: ScenarioField
  values: ScenarioForm
  errors: ScenarioErrors
  multiline?: boolean
  rows?: number
  hint?: string
  type?: 'text' | 'number'
  onChange: (field: ScenarioField, value: string) => void
}) {
  const error = errors[field]
  const label = form.fields[field as keyof typeof form.fields]
  const ids = useFieldIds({ label, hint, error })
  const max = field in textLimits ? textLimits[field as keyof typeof textLimits] : undefined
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
          maxLength={max}
          onChange={(event) => onChange(field, event.target.value)}
        />
      ) : (
        <Input
          {...common}
          type={type}
          inputMode={type === 'number' ? 'numeric' : undefined}
          min={type === 'number' ? scenarioLimits.minutes.min : undefined}
          max={type === 'number' ? scenarioLimits.minutes.max : undefined}
          maxLength={max}
          onChange={(event) => onChange(field, event.target.value)}
        />
      )}
      <FieldNotes ids={ids} hint={hint} error={error} />
    </div>
  )
}

const linesHint = (field: keyof typeof lineLimits) =>
  interpolate(form.hints.lines, { max: lineLimits[field].lines })

export function ScenarioFormView({
  onSave,
  onCancel,
}: {
  onSave: (input: ScenarioInput) => Promise<void>
  onCancel: () => void
}) {
  const titleId = useId()
  const [values, setValues] = useState<ScenarioForm>(emptyScenarioForm)
  const [errors, setErrors] = useState<ScenarioErrors>({})
  const [state, setState] = useState<'idle' | 'saving' | 'invalid' | 'failed'>('idle')
  const change = (field: ScenarioField, value: string) => {
    setValues((current) => ({ ...current, [field]: value }))
    setErrors((current) => (current[field] ? { ...current, [field]: undefined } : current))
  }
  const props = { values, errors, onChange: change }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const result = validateScenario(values)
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
    <form className="rc-box rc-scenario-form" aria-labelledby={titleId} onSubmit={submit} noValidate>
      <header className="rc-setup-head">
        <h2 id={titleId}>{form.title}</h2>
        <p className="rc-setup-sub">{form.sub}</p>
      </header>
      <div className="rc-scenario-grid">
        <TextField field="title" {...props} />
        <Select
          label={form.fields.kind}
          name="kind"
          value={values.kind}
          options={scenarioKinds.map((kind) => ({ value: kind, label: text.kinds[kind] }))}
          onChange={(kind) => setValues((current) => ({ ...current, kind }))}
        />
        <RadioGroup
          label={form.fields.difficulty}
          name="difficulty"
          look="pill"
          value={values.difficulty}
          options={scenarioDifficulties.map((value) => ({ value, label: text.difficulties[value] }))}
          onChange={(difficulty) => setValues((current) => ({ ...current, difficulty }))}
        />
        <TextField
          field="estimatedMinutes"
          type="number"
          hint={interpolate(form.hints.minutes, scenarioLimits.minutes)}
          {...props}
        />
      </div>
      <div className="rc-scenario-grid">
        <TextField field="personaName" {...props} />
        <TextField field="personaRole" {...props} />
        <TextField field="schoolName" {...props} />
        <TextField field="greeting" hint={form.hints.greeting} {...props} />
      </div>
      <TextField field="manner" multiline rows={2} {...props} />
      <div className="rc-scenario-grid">
        <TextField field="facts" multiline hint={linesHint('facts')} {...props} />
        <TextField field="objections" multiline hint={linesHint('objections')} {...props} />
      </div>
      <TextField field="acceptance" multiline rows={2} {...props} />
      <div className="rc-scenario-grid">
        <TextField field="briefing" multiline hint={linesHint('briefing')} {...props} />
        <TextField field="scorecard" multiline hint={linesHint('scorecard')} {...props} />
      </div>
      <TextField field="objective" {...props} />
      <TextField field="evalPrompt" multiline rows={2} hint={form.hints.evalPrompt} {...props} />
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

function DetailList({
  title,
  items,
  ordered = false,
}: {
  title: string
  items: readonly string[]
  ordered?: boolean
}) {
  if (items.length === 0) return null
  const List = ordered ? 'ol' : 'ul'
  return (
    <div className="rc-scenario-detail">
      <dt>{title}</dt>
      <dd>
        <List>
          {items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </List>
      </dd>
    </div>
  )
}

function DetailText({ title, value }: { title: string; value: string }) {
  if (!value) return null
  return (
    <div className="rc-scenario-detail">
      <dt>{title}</dt>
      <dd>{value}</dd>
    </div>
  )
}

export function ScenarioCard({
  scenario,
  onRemove,
}: {
  scenario: Scenario
  onRemove: (id: string) => Promise<void>
}) {
  const [open, setOpen] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle')
  const detailsId = useId()
  const remove = () => {
    setState('busy')
    onRemove(scenario.id).catch(() => setState('failed'))
  }
  return (
    <li className="rc-card rc-scenario">
      <h3 className="rc-card-head">
        <Phone aria-hidden="true" />
        <span className="rc-card-title">{scenario.title}</span>
      </h3>
      <p className="rc-scenario-tags">
        <Chip>{text.kinds[scenario.kind]}</Chip>
        <Chip outlined>{text.difficulties[scenario.difficulty]}</Chip>
        <Chip>{plural(scenario.estimatedMinutes, text.minutes)}</Chip>
      </p>
      <p className="rc-scenario-persona">
        {interpolate(text.persona, {
          name: scenario.personaName,
          role: scenario.personaRole,
          school: scenario.schoolName,
        })}
      </p>
      <p className="rc-scenario-objective">
        <b>{text.objective}:</b> {scenario.objective}
      </p>
      {open ? (
        <dl id={detailsId} className="rc-scenario-details">
          <DetailList title={text.briefing} items={scenario.briefing} />
          <DetailText title={text.manner} value={scenario.persona.manner} />
          <DetailList title={text.facts} items={scenario.persona.facts} />
          <DetailList title={text.objections} items={scenario.persona.objections} ordered />
          <DetailText title={text.acceptance} value={scenario.persona.acceptance} />
          <DetailList title={text.scorecard} items={scenario.scorecard} ordered />
        </dl>
      ) : null}
      {confirming ? (
        <fieldset className="rc-confirm">
          <legend className="rc-confirm-text">
            {interpolate(text.confirmRemove, { title: scenario.title })}
          </legend>
          <Button size="sm" variant="primary" disabled={state === 'busy'} onClick={remove}>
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
            aria-label={interpolate(text.removeFor, { title: scenario.title })}
            onClick={() => setConfirming(true)}
          >
            {text.remove}
          </Button>
        </div>
      )}
    </li>
  )
}

export function ScenariosView({
  scenarios,
  onAdd,
  onRemove,
  initialAdding = false,
}: {
  scenarios: readonly Scenario[]
  onAdd: (input: ScenarioInput) => Promise<void>
  onRemove: (id: string) => Promise<void>
  initialAdding?: boolean
}) {
  const [adding, setAdding] = useState(initialAdding)
  const [notice, setNotice] = useState('')
  return (
    <div className="e-body rc-scenarios">
      <ModelHead
        eyebrow={messages.writingLibrary.eyebrow}
        title={text.title}
        summary={`${plural(scenarios.length, text.summary)}. ${text.intro}`}
        actions={
          adding ? null : (
            <Button variant="primary" onClick={() => setAdding(true)}>
              <Plus aria-hidden="true" />
              {text.add}
            </Button>
          )
        }
      />
      <p className="e-visually-hidden" role="status">
        {notice}
      </p>
      {adding ? (
        <ScenarioFormView
          onCancel={() => setAdding(false)}
          onSave={async (input) => {
            await onAdd(input)
            setAdding(false)
            setNotice(form.created)
          }}
        />
      ) : null}
      {scenarios.length === 0 ? (
        adding ? null : (
          <EmptyState icon={Phone} title={text.empty.title} text={text.empty.text} />
        )
      ) : (
        <ul className="rc-scenario-list">
          {scenarios.map((scenario) => (
            <ScenarioCard
              key={scenario.id}
              scenario={scenario}
              onRemove={async (id) => {
                await onRemove(id)
                setNotice(text.removed)
              }}
            />
          ))}
        </ul>
      )}
    </div>
  )
}

function ScenariosHeader() {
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

export function ScenariosLink() {
  return (
    <ButtonLink to={scenariosPath} size="sm" variant="tertiary">
      <Phone aria-hidden="true" />
      {text.action}
    </ButtonLink>
  )
}

export function ScenariosPage() {
  const { client } = useRecruiting()
  const load = useCallback(() => client.listScenarios(), [client])
  const { state, reload, replace } = useLoader(load)

  useEffect(() => {
    document.title = pageTitle(text.title)
  }, [])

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
    const scenarios = state.data
    return (
      <ScenariosView
        scenarios={scenarios}
        onAdd={async (input) => {
          const created = await client.addScenario(input)
          replace([...scenarios, created])
        }}
        onRemove={async (id) => {
          await client.removeScenario(id)
          replace(scenarios.filter((scenario) => scenario.id !== id))
        }}
      />
    )
  }

  return (
    <>
      <ScenariosHeader />
      <h1 className="e-visually-hidden">{text.title}</h1>
      {body()}
    </>
  )
}
