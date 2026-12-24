import {
  ArrowDown,
  ArrowUp,
  EnvelopeSimple,
  Fish,
  LockSimple,
  PaperPlaneTilt,
  Plus,
  Trash,
} from '@phosphor-icons/react'
import { type ReactNode, useCallback, useId, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { useResource } from '../../api/use-resource.js'
import { interpolate, normalize, plural } from '../../i18n/format.js'
import { PageHeader } from '../../shell/page-header.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { Checkbox } from '../../ui/checkbox.js'
import { DatePicker } from '../../ui/date-picker.js'
import { HelpTip } from '../../ui/help-tip.js'
import { RadioGroup } from '../../ui/radio-group.js'
import { ResourceView } from '../../ui/resource-view.js'
import { Select } from '../../ui/select.js'
import { loadTrackTypes, type TrackType } from './api.js'
import { emailMessages } from './email-messages.js'
import {
  bodyParagraphs,
  bodyText,
  type EditorState,
  type EditorUnit,
  editorProblem,
  emailsOf,
  gapOptions,
  hourOptions,
  moveStep,
  newEmailStep,
  planSummary,
  recurrenceOptions,
  removeStep,
  repeatOptions,
  weekOrder,
  windowOptions,
  withOption,
} from './email-plan.js'
import {
  createTrack,
  createTrackType,
  defaultEmailPlan,
  type EmailBoard,
  type EmailPlan,
  type EmailStep,
  errorCode,
  loadEmailBoard,
  loadSettings,
  maxEmailSteps,
  type SettingsStep,
  saveSettings,
  sendTest,
  type TrackAudience,
  type TrackSettings,
} from './emails-api.js'
import { KindIcon } from './icons.js'
import { messages } from './messages.js'
import { securityTrackId } from './track-view.js'
import { trackPageRoute, tracksRoute } from './tracks-page.js'
import './emails.css'
import { Input, Textarea } from '../../ui/input.js'

const text = emailMessages.editor

const newTypePrefix = 'new:'

export const newTypeOption = (name: string) => ({
  value: `${newTypePrefix}${name}`,
  label: interpolate(text.newType, { name }),
})

export function typeOptions(types: readonly TrackType[], value: string) {
  const options = types.map((type) => ({ value: type.id, label: type.name }))
  return value.startsWith(newTypePrefix)
    ? [...options, { value, label: value.slice(newTypePrefix.length) }]
    : options
}

export function typedType(types: readonly TrackType[], query: string) {
  const name = query.trim().replace(/\s+/g, ' ').slice(0, 40)
  const known = types.some((type) => normalize(type.name) === normalize(name))
  return known ? null : newTypeOption(name)
}

const savedType = async (value: string) =>
  value.startsWith(newTypePrefix) ? (await createTrackType(value.slice(newTypePrefix.length))).id : value

const defaultType = 'development'

export function initialState(settings: TrackSettings | null): EditorState {
  if (settings) {
    return {
      title: settings.title,
      type: settings.type,
      required: settings.required,
      dueOn: settings.dueOn,
      audience: settings.audience,
      plan: settings.emailPlan,
      units: settings.units,
    }
  }
  const unit: EditorUnit = { id: 'emails', title: 'E-mails', steps: [] }
  return {
    title: '',
    type: defaultType,
    required: false,
    dueOn: null,
    audience: { kind: 'everyone' },
    plan: defaultEmailPlan,
    units: [{ ...unit, steps: [newEmailStep([unit], 'plain', [])] }],
  }
}

function Row({
  label,
  hint,
  htmlFor,
  children,
}: {
  label: string
  hint?: string
  htmlFor?: string
  children: ReactNode
}) {
  return (
    <div className="pe-row">
      <div className="pe-rule">
        {htmlFor ? (
          <label className="pe-rule-name" htmlFor={htmlFor}>
            {label}
          </label>
        ) : (
          <span className="pe-rule-name">{label}</span>
        )}
        {hint ? <small className="e-muted">{hint}</small> : null}
      </div>
      <div className="pe-value">{children}</div>
    </div>
  )
}

function NumberSelect({
  id,
  value,
  options,
  label,
  disabled,
  onChange,
}: {
  id: string
  value: number
  options: readonly number[]
  label: (value: number) => string
  disabled?: boolean
  onChange: (value: number) => void
}) {
  return (
    <Select
      id={id}
      className="pe-select"
      value={value}
      disabled={disabled}
      options={withOption(options, value).map((option) => ({ value: option, label: label(option) }))}
      onChange={onChange}
    />
  )
}

function toggled(list: readonly string[], id: string, on: boolean): string[] {
  return on ? [...new Set([...list, id])] : list.filter((item) => item !== id)
}

function AudienceField({
  board,
  trackId,
  audience,
  initial,
  disabled,
  onChange,
}: {
  board: EmailBoard
  trackId: string | null
  audience: TrackAudience
  initial: TrackAudience
  disabled: boolean
  onChange: (audience: TrackAudience) => void
}) {
  const kinds: TrackAudience['kind'][] = ['everyone', 'leaders', 'teams', 'positions']
  if (trackId !== securityTrackId) kinds.splice(2, 0, 'security_trained')
  if (initial.kind === 'people' || initial.kind === 'newcomers') kinds.push(initial.kind)
  const choose = (kind: TrackAudience['kind']) => {
    if (kind === 'teams') onChange({ kind, teamIds: audience.kind === 'teams' ? audience.teamIds : [] })
    else if (kind === 'positions') {
      onChange({ kind, positionIds: audience.kind === 'positions' ? audience.positionIds : [] })
    } else if (kind === 'people' || kind === 'newcomers') onChange(initial)
    else onChange({ kind })
  }
  const options =
    audience.kind === 'teams'
      ? board.teams.map((team) => ({ id: team.id, label: team.name }))
      : board.positions
          .filter(
            (position) =>
              !position.archived ||
              (audience.kind === 'positions' && audience.positionIds.includes(position.id)),
          )
          .map((position) => ({ id: position.id, label: position.title }))
  const picked =
    audience.kind === 'teams' ? audience.teamIds : audience.kind === 'positions' ? audience.positionIds : []
  const pick = (id: string, on: boolean) => {
    if (audience.kind === 'teams') onChange({ kind: 'teams', teamIds: toggled(audience.teamIds, id, on) })
    if (audience.kind === 'positions') {
      onChange({ kind: 'positions', positionIds: toggled(audience.positionIds, id, on) })
    }
  }
  return (
    <fieldset className="pe-fieldset" disabled={disabled}>
      <legend className="e-visually-hidden">{text.rows.audience.label}</legend>
      <RadioGroup
        label={text.rows.audience.label}
        hideLabel
        look="pill"
        className="pe-seg"
        disabled={disabled}
        options={kinds.map((kind) => ({
          value: kind,
          label:
            kind === 'people'
              ? `${text.audience.people} (${initial.kind === 'people' ? initial.personIds.length : 0})`
              : text.audience[kind],
        }))}
        value={audience.kind}
        onChange={choose}
      />
      {audience.kind === 'security_trained' ? (
        <p className="e-muted ph-note">{plural(board.securityTrained, text.audience.trained)}</p>
      ) : null}
      {audience.kind === 'teams' || audience.kind === 'positions' ? (
        options.length === 0 ? (
          <p className="e-muted ph-note">
            {audience.kind === 'teams' ? text.audience.noTeams : text.audience.noPositions}
          </p>
        ) : (
          <div className="pe-checks">
            {options.map((option) => (
              <Checkbox
                key={option.id}
                className="ph-check"
                checked={picked.includes(option.id)}
                disabled={disabled}
                onChange={(on) => pick(option.id, on)}
              >
                {option.label}
              </Checkbox>
            ))}
          </div>
        )
      ) : null}
    </fieldset>
  )
}

function TestButton({ scenarioKey }: { scenarioKey: string }) {
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ text: string; error: boolean } | null>(null)
  const test = async () => {
    setBusy(true)
    setNote(null)
    try {
      const result = await sendTest(scenarioKey)
      setNote({
        text: result.dryRun ? text.step.testLogged : interpolate(text.step.testSent, { to: result.to }),
        error: false,
      })
    } catch {
      setNote({ text: text.step.testFailed, error: true })
    } finally {
      setBusy(false)
    }
  }
  return (
    <span className="pe-test">
      <Button size="sm" disabled={busy} onClick={() => void test()}>
        <PaperPlaneTilt aria-hidden="true" />
        {busy ? text.step.testing : text.step.test}
      </Button>
      {note ? (
        <span className={note.error ? 'ph-error' : 'ph-ok'} role={note.error ? 'alert' : 'status'}>
          {note.text}
        </span>
      ) : null}
    </span>
  )
}

function BaitFields({
  step,
  board,
  disabled,
  onChange,
}: {
  step: EmailStep & { email: { type: 'bait' } }
  board: EmailBoard
  disabled: boolean
  onChange: (scenarioKeys: string[]) => void
}) {
  const keys = step.email.scenarioKeys
  return (
    <fieldset className="pe-fieldset" disabled={disabled}>
      <legend className="pe-rule-name">{text.step.scenarios}</legend>
      <small className="e-muted">{text.step.scenariosHint}</small>
      <ul className="pe-scenarios">
        {board.scenarios
          .filter((scenario) => scenario.ready || keys.includes(scenario.key))
          .map((scenario) => (
            <li key={scenario.key} className="pe-scenario">
              <span className="pe-scenario-main">
                <Checkbox
                  className="ph-check"
                  checked={keys.includes(scenario.key)}
                  disabled={disabled}
                  onChange={(on) => onChange(toggled(keys, scenario.key, on))}
                >
                  {scenario.label}
                </Checkbox>
                <span className="e-muted pe-from" title={scenario.fromAddress}>
                  {scenario.fromAddress}
                </span>
              </span>
              {keys.includes(scenario.key) && scenario.ready ? (
                <TestButton scenarioKey={scenario.key} />
              ) : null}
            </li>
          ))}
      </ul>
    </fieldset>
  )
}

function PlainFields({
  step,
  ready,
  disabled,
  onChange,
}: {
  step: EmailStep & { email: { type: 'plain' } }
  ready: boolean
  disabled: boolean
  onChange: (email: { subject: string; body: string[] }) => void
}) {
  const id = useId()
  const [draft, setDraft] = useState(() => bodyText(step.email.body))
  return (
    <div className="pe-fieldset">
      {ready ? null : <p className="e-muted ph-note">{text.step.noSender}</p>}
      <label className="pe-rule-name" htmlFor={`${id}-subject`}>
        {text.step.subject}
      </label>
      <Input
        id={`${id}-subject`}
        maxLength={200}
        disabled={disabled}
        value={step.email.subject}
        onChange={(event) => onChange({ subject: event.target.value, body: step.email.body })}
      />
      <label className="pe-rule-name" htmlFor={`${id}-body`}>
        {text.step.body}
      </label>
      <Textarea
        id={`${id}-body`}
        rows={5}
        disabled={disabled}
        value={draft}
        aria-describedby={`${id}-body-hint`}
        onChange={(event) => {
          setDraft(event.target.value)
          onChange({ subject: step.email.subject, body: bodyParagraphs(event.target.value) })
        }}
      />
      <small className="e-muted" id={`${id}-body-hint`}>
        {text.step.bodyHint}
      </small>
    </div>
  )
}

function EmailStepCard({
  step,
  board,
  first,
  last,
  disabled,
  onChange,
  onMove,
  onRemove,
}: {
  step: EmailStep
  board: EmailBoard
  first: boolean
  last: boolean
  disabled: boolean
  onChange: (step: EmailStep) => void
  onMove: (by: -1 | 1) => void
  onRemove: () => void
}) {
  const id = useId()
  const Icon = step.email.type === 'bait' ? Fish : EnvelopeSimple
  const name = step.title || (step.email.type === 'bait' ? text.step.baitLabel : text.step.plainLabel)
  return (
    <li className="pe-step pe-step-email">
      <div className="pe-step-head">
        <Icon aria-hidden="true" className="pe-step-icon" />
        <span className="pe-step-kind">
          {step.email.type === 'bait' ? text.step.baitLabel : text.step.plainLabel}
        </span>
        <span className="pe-spacer" />
        <Button
          size="sm"
          variant="quiet"
          aria-label={interpolate(text.step.up, { title: name })}
          disabled={disabled || first}
          onClick={() => onMove(-1)}
        >
          <ArrowUp aria-hidden="true" />
        </Button>
        <Button
          size="sm"
          variant="quiet"
          aria-label={interpolate(text.step.down, { title: name })}
          disabled={disabled || last}
          onClick={() => onMove(1)}
        >
          <ArrowDown aria-hidden="true" />
        </Button>
        <Button
          size="sm"
          variant="quiet"
          aria-label={interpolate(text.step.remove, { title: name })}
          disabled={disabled}
          onClick={onRemove}
        >
          <Trash aria-hidden="true" />
        </Button>
      </div>
      <label className="pe-rule-name" htmlFor={`${id}-title`}>
        {text.step.title}
      </label>
      <Input
        id={`${id}-title`}
        maxLength={120}
        disabled={disabled}
        value={step.title}
        onChange={(event) => onChange({ ...step, title: event.target.value })}
      />
      {step.email.type === 'bait' ? (
        <BaitFields
          step={step as EmailStep & { email: { type: 'bait' } }}
          board={board}
          disabled={disabled}
          onChange={(scenarioKeys) => onChange({ ...step, email: { type: 'bait', scenarioKeys } })}
        />
      ) : (
        <PlainFields
          step={step as EmailStep & { email: { type: 'plain' } }}
          ready={board.sending.plainReady}
          disabled={disabled}
          onChange={(email) => onChange({ ...step, email: { type: 'plain', ...email } })}
        />
      )}
    </li>
  )
}

function LessonStep({ step }: { step: Extract<SettingsStep, { kind: 'lesson' }> }) {
  return (
    <li className="pe-step pe-step-lesson">
      <KindIcon kind={step.lessonKind} className="pe-step-icon" />
      <span className="pe-step-title">{step.title}</span>
      <span className="lr-kind">{messages.kinds[step.lessonKind]}</span>
    </li>
  )
}

function StepsField({
  board,
  units,
  hasLessons,
  disabled,
  onChange,
}: {
  board: EmailBoard
  units: EditorUnit[]
  hasLessons: boolean
  disabled: boolean
  onChange: (units: EditorUnit[]) => void
}) {
  const full = emailsOf({ units }).length >= maxEmailSteps
  const ready = board.scenarios.filter((scenario) => scenario.ready).map((scenario) => scenario.key)
  const add = (unitId: string, type: 'bait' | 'plain') =>
    onChange(
      units.map((unit) =>
        unit.id === unitId ? { ...unit, steps: [...unit.steps, newEmailStep(units, type, ready)] } : unit,
      ),
    )
  const change = (next: EmailStep) =>
    onChange(
      units.map((unit) => ({
        ...unit,
        steps: unit.steps.map((step) => (step.id === next.id ? next : step)),
      })),
    )
  return (
    <div className="pe-units">
      {units.map((unit) => (
        <section key={unit.id} className="pe-unit" aria-label={unit.title}>
          {hasLessons ? <h3 className="pe-unit-title">{unit.title}</h3> : null}
          <ol className="pe-steps">
            {unit.steps.map((step, index) =>
              step.kind === 'lesson' ? (
                <LessonStep key={step.id} step={step} />
              ) : (
                <EmailStepCard
                  key={step.id}
                  step={step}
                  board={board}
                  first={index === 0}
                  last={index === unit.steps.length - 1}
                  disabled={disabled}
                  onChange={change}
                  onMove={(by) => onChange(moveStep(units, unit.id, step.id, by))}
                  onRemove={() => onChange(removeStep(units, step.id))}
                />
              ),
            )}
          </ol>
          <div className="ph-actions">
            <Button size="sm" disabled={disabled || full} onClick={() => add(unit.id, 'bait')}>
              <Plus aria-hidden="true" />
              {text.step.addBait}
            </Button>
            <Button size="sm" disabled={disabled || full} onClick={() => add(unit.id, 'plain')}>
              <Plus aria-hidden="true" />
              {text.step.addPlain}
            </Button>
          </div>
        </section>
      ))}
      {full ? (
        <p className="e-muted ph-note">{interpolate(text.step.limit, { count: maxEmailSteps })}</p>
      ) : null}
    </div>
  )
}

export function TrackEditor({
  board,
  types,
  settings,
  onSaved,
  onCancel,
}: {
  board: EmailBoard
  types: readonly TrackType[]
  settings: TrackSettings | null
  onSaved: (trackId: string) => void
  onCancel: () => void
}) {
  const id = useId()
  const [initial] = useState(() => initialState(settings))
  const [state, setState] = useState<EditorState>(initial)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const locked = settings?.locked ?? false
  const hasLessons = settings?.hasLessons ?? false
  const plan = state.plan
  const emails = emailsOf(state)
  const baited = emails.some((step) => step.email.type === 'bait')
  const setPlan = (change: Partial<EmailPlan>) =>
    setState((current) => ({ ...current, plan: { ...current.plan, ...change } }))
  const submit = async () => {
    const found = editorProblem(state, hasLessons)
    if (found) {
      setProblem(found)
      return
    }
    setBusy(true)
    setProblem(null)
    const title = state.title.trim()
    try {
      const type = await savedType(state.type)
      const saved = settings
        ? await saveSettings(settings.id, {
            title,
            type,
            required: state.required,
            dueOn: state.dueOn,
            audience: state.audience,
            emailPlan: state.plan,
            units: state.units.map((unit) => ({
              id: unit.id,
              steps: unit.steps.map((step) =>
                step.kind === 'lesson' ? { kind: 'lesson' as const, id: step.id } : step,
              ),
            })),
          })
        : await createTrack({
            title,
            type,
            audience: state.audience,
            emailPlan: state.plan,
            steps: emails,
          })
      onSaved(saved.id)
    } catch (error) {
      const code = errorCode(error)
      setProblem(code === 'failed' ? text.failed : emailMessages.panel.failed[code])
      setBusy(false)
    }
  }
  const days = (count: number) => plural(count, text.days)
  const hour = (value: number) => interpolate(text.hour, { hour: value })
  return (
    <form
      className="pe"
      aria-labelledby={`${id}-title`}
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
    >
      <div className="pe-head">
        <div className="pe-title">
          <span className="pe-crumb e-muted">{text.crumb}</span>
          <h2 className="e-h2" id={`${id}-title`}>
            {settings ? settings.title : text.newTitle}
          </h2>
        </div>
        <span className="pe-spacer" />
        <div className="ph-actions">
          <Button disabled={busy} onClick={onCancel}>
            {text.cancel}
          </Button>
          <Button type="submit" variant="primary" disabled={busy}>
            {busy ? text.saving : settings ? text.save : text.create}
          </Button>
        </div>
        {problem ? (
          <p className="ph-error pe-head-error" role="alert">
            {problem}
          </p>
        ) : null}
      </div>
      {locked ? (
        <p className="ph-sending" role="status">
          <LockSimple aria-hidden="true" />
          {text.locked}
        </p>
      ) : null}
      <div className="pe-fixed">
        <span className="pe-fixed-title">
          {text.fixedLabel}
          <HelpTip label={text.fixedLabel} text={text.fixedHelp} />
        </span>
        <ul className="pe-chips">
          {text.fixed
            .filter((rule) => baited || !rule.bait)
            .map((rule) => (
              <li key={rule.label} className="pe-chip">
                <LockSimple aria-hidden="true" />
                <span className="e-muted">{rule.label}</span>
                {rule.value}
              </li>
            ))}
        </ul>
      </div>
      <div className="pe-tbl">
        <div className="pe-th" aria-hidden="true">
          <span>{text.columns.rule}</span>
          <span>{text.columns.value}</span>
        </div>
        <Row label={text.rows.name.label} hint={text.rows.name.hint} htmlFor={`${id}-name`}>
          <Input
            id={`${id}-name`}
            maxLength={120}
            value={state.title}
            placeholder={text.namePlaceholder}
            onChange={(event) => setState((current) => ({ ...current, title: event.target.value }))}
          />
        </Row>
        <Row label={text.rows.type.label} hint={text.rows.type.hint} htmlFor={`${id}-type`}>
          <Select
            id={`${id}-type`}
            className="pe-type"
            searchable
            value={state.type}
            options={typeOptions(types, state.type)}
            createOption={(query) => typedType(types, query)}
            onChange={(type) => setState((current) => ({ ...current, type }))}
          />
        </Row>
        <Row label={text.rows.audience.label} hint={text.rows.audience.hint}>
          <AudienceField
            board={board}
            trackId={settings?.id ?? null}
            audience={state.audience}
            initial={initial.audience}
            disabled={locked}
            onChange={(audience) => setState((current) => ({ ...current, audience }))}
          />
        </Row>
        {hasLessons ? (
          <Row label={text.rows.required.label} hint={text.rows.required.hint}>
            <Checkbox
              className="ph-check"
              checked={state.required}
              onChange={(required) => setState((current) => ({ ...current, required }))}
            >
              {text.required}
            </Checkbox>
          </Row>
        ) : null}
        {hasLessons ? (
          <Row label={text.rows.due.label} hint={text.rows.due.hint}>
            <DatePicker
              className="ph-due"
              aria-label={text.rows.due.label}
              value={state.dueOn}
              onChange={(dueOn) => setState((current) => ({ ...current, dueOn }))}
            />
          </Row>
        ) : null}
        <Row label={text.rows.steps.label} hint={text.rows.steps.hint}>
          <StepsField
            board={board}
            units={state.units}
            hasLessons={hasLessons}
            disabled={locked}
            onChange={(units) => setState((current) => ({ ...current, units }))}
          />
        </Row>
        {emails.length > 0 ? (
          <>
            <Row label={text.rows.window.label} hint={text.rows.window.hint} htmlFor={`${id}-window`}>
              <NumberSelect
                id={`${id}-window`}
                value={plan.windowDays}
                options={windowOptions}
                label={days}
                disabled={locked}
                onChange={(windowDays) => setPlan({ windowDays })}
              />
            </Row>
            <Row label={text.rows.gap.label} hint={text.rows.gap.hint} htmlFor={`${id}-gap`}>
              <NumberSelect
                id={`${id}-gap`}
                value={plan.gapDays}
                options={gapOptions}
                label={days}
                disabled={locked || emails.length === 1}
                onChange={(gapDays) => setPlan({ gapDays })}
              />
            </Row>
            <Row label={text.rows.days.label} hint={text.rows.days.hint}>
              <fieldset className="pe-fieldset" disabled={locked}>
                <legend className="e-visually-hidden">{text.rows.days.label}</legend>
                <div className="pe-seg pe-week">
                  {weekOrder.map((day) => (
                    <Checkbox
                      key={day}
                      look="pill"
                      aria-label={text.weekdays[day]}
                      checked={plan.sendDays.includes(day)}
                      disabled={locked}
                      onChange={(on) =>
                        setPlan({
                          sendDays: on
                            ? [...plan.sendDays, day].sort((a, b) => a - b)
                            : plan.sendDays.filter((item) => item !== day),
                        })
                      }
                    >
                      {text.weekdaysShort[day]}
                    </Checkbox>
                  ))}
                </div>
              </fieldset>
            </Row>
            <Row label={text.rows.hours.label} hint={text.rows.hours.hint}>
              <div className="pe-hours">
                <label htmlFor={`${id}-from`}>{text.hourFrom}</label>
                <NumberSelect
                  id={`${id}-from`}
                  value={plan.startHour}
                  options={hourOptions.slice(0, 24)}
                  label={hour}
                  disabled={locked}
                  onChange={(startHour) => setPlan({ startHour })}
                />
                <label htmlFor={`${id}-to`}>{text.hourTo}</label>
                <NumberSelect
                  id={`${id}-to`}
                  value={plan.endHour}
                  options={hourOptions.slice(1)}
                  label={hour}
                  disabled={locked}
                  onChange={(endHour) => setPlan({ endHour })}
                />
              </div>
            </Row>
            {baited ? (
              <Row label={text.rows.repeat.label} hint={text.rows.repeat.hint} htmlFor={`${id}-repeat`}>
                <NumberSelect
                  id={`${id}-repeat`}
                  value={plan.repeatAfterDays}
                  options={repeatOptions}
                  label={(count) => (count === 0 ? text.repeatAny : days(count))}
                  disabled={locked}
                  onChange={(repeatAfterDays) => setPlan({ repeatAfterDays })}
                />
              </Row>
            ) : null}
            <Row
              label={text.rows.recurrence.label}
              hint={text.rows.recurrence.hint}
              htmlFor={`${id}-recurrence`}
            >
              <NumberSelect
                id={`${id}-recurrence`}
                value={plan.everyMonths}
                options={recurrenceOptions}
                label={(months) => text.recurrence[months] ?? String(months)}
                disabled={locked}
                onChange={(everyMonths) => setPlan({ everyMonths })}
              />
            </Row>
          </>
        ) : null}
      </div>
      {emails.length > 0 ? (
        <p className="pe-summary" aria-live="polite">
          {planSummary(plan, emails.length, hasLessons)}
        </p>
      ) : null}
    </form>
  )
}

export function TrackEditorPage() {
  const { trackId = null } = useParams()
  const navigate = useNavigate()
  const load = useCallback(
    async (signal: AbortSignal) => {
      const [board, types, settings] = await Promise.all([
        loadEmailBoard(signal),
        loadTrackTypes(signal),
        trackId ? loadSettings(trackId)(signal) : null,
      ])
      return { board, types, settings }
    },
    [trackId],
  )
  const resource = useResource(load)
  const backRoute = trackId ? trackPageRoute(trackId) : tracksRoute
  const back = () => navigate(backRoute)
  return (
    <>
      <PageHeader
        title={messages.overview.title}
        actions={
          <ButtonLink to={backRoute}>
            {trackId ? emailMessages.backToTrack : emailMessages.backToTracks}
          </ButtonLink>
        }
      />
      <div className="e-body">
        <ResourceView
          resource={resource}
          loading={emailMessages.loading}
          shape="sections"
          rows={5}
          error={{ title: emailMessages.loadError, ...emailMessages.failure }}
        >
          {({ board, types, settings }) => (
            <TrackEditor
              board={board}
              types={types}
              settings={settings}
              onSaved={(id) => navigate(trackPageRoute(id))}
              onCancel={back}
            />
          )}
        </ResourceView>
      </div>
    </>
  )
}
