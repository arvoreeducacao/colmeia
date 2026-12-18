import { Plus, SealCheck, Trash, User, WarningCircle } from '@phosphor-icons/react'
import { useEffect, useId, useState } from 'react'
import { interpolate } from '../../i18n/format.js'
import { AiMark } from '../../ui/ai.js'
import { Button } from '../../ui/button.js'
import { Checkbox } from '../../ui/checkbox.js'
import { Input } from '../../ui/input.js'
import { Select } from '../../ui/select.js'
import type { FlowDefinition, FlowStep } from './api.js'
import { dayText, problemsOf, stepExtras, stepPhases } from './definition.js'
import { messages } from './messages.js'

const text = messages.step
const none = 'none'

export type Action = { key: string; name: string }

type FlowAnchor = FlowDefinition['anchor']

export function AgentMark() {
  return <AiMark />
}

function StepForm({
  step,
  anchor,
  actions,
  onChange,
  onRemove,
  onClose,
}: {
  step: FlowStep
  anchor: FlowAnchor
  actions: readonly Action[]
  onChange: (change: Partial<FlowStep>) => void
  onRemove: () => void
  onClose: () => void
}) {
  const id = useId()
  const [day, setDay] = useState(String(step.day))
  useEffect(() => {
    if (!Number.isNaN(step.day) && Number(day) !== step.day) setDay(String(step.day))
  }, [step.day, day])
  const problems = problemsOf(step)
  const ownerOptions = (Object.keys(messages.owners) as FlowStep['owner'][])
    .filter((owner) => owner !== 'agent' || actions.length > 0 || step.owner === 'agent')
    .map((owner) => ({ value: owner, label: messages.owners[owner] }))
  const actionOptions = [
    { value: none, label: text.noAction },
    ...actions.map((action) => ({ value: action.key, label: action.name })),
  ]
  const approvalOptions = [
    { value: none, label: text.noApproval },
    ...(Object.keys(messages.approvers) as NonNullable<FlowStep['approval']>[]).map((approver) => ({
      value: approver,
      label: messages.approvers[approver].charAt(0).toUpperCase() + messages.approvers[approver].slice(1),
    })),
  ]
  const optional = (value: string) => (value.trim() ? value : null)
  return (
    <fieldset className="st-form" aria-label={interpolate(messages.steps.edit, { name: step.name })}>
      <label className="e-field" htmlFor={`${id}-name`}>
        <span className="e-label">{text.name}</span>
        <Input
          id={`${id}-name`}
          value={step.name}
          maxLength={80}
          onChange={(event) => onChange({ name: event.target.value })}
        />
      </label>
      <label className="e-field" htmlFor={`${id}-detail`}>
        <span className="e-label">{text.detail}</span>
        <Input
          id={`${id}-detail`}
          value={step.detail ?? ''}
          maxLength={160}
          onChange={(event) => onChange({ detail: optional(event.target.value) })}
        />
      </label>
      <div className="e-field">
        <label className="e-label" htmlFor={`${id}-day`}>
          {text.day}
        </label>
        <Input
          id={`${id}-day`}
          className="st-day"
          inputMode="numeric"
          value={day}
          aria-describedby={`${id}-day-hint`}
          aria-invalid={problems.includes('day') || undefined}
          onChange={(event) => {
            setDay(event.target.value)
            const value = Number(event.target.value)
            onChange({ day: event.target.value.trim() && Number.isInteger(value) ? value : Number.NaN })
          }}
        />
        <span id={`${id}-day-hint`} className={problems.includes('day') ? 'e-field-error' : 'e-field-hint'}>
          {problems.includes('day')
            ? text.dayInvalid
            : interpolate(text.dayHint, { anchor: messages.rules.anchors[anchor] })}
        </span>
        <Checkbox checked={step.until} onChange={(until) => onChange({ until })}>
          {text.until}
        </Checkbox>
      </div>
      <Select
        label={text.owner}
        options={ownerOptions}
        value={step.owner}
        onChange={(owner) => onChange({ owner })}
      />
      <Select
        label={text.action}
        options={actionOptions}
        value={step.action ?? none}
        disabled={actions.length === 0}
        hint={actions.length === 0 ? text.noActions : undefined}
        error={problems.includes('action') ? text.actionNeeded : undefined}
        onChange={(action) => onChange({ action: action === none ? null : action })}
      />
      <label className="e-field" htmlFor={`${id}-prepares`}>
        <span className="e-label">{text.prepares}</span>
        <Input
          id={`${id}-prepares`}
          value={step.prepares ?? ''}
          maxLength={160}
          onChange={(event) => onChange({ prepares: optional(event.target.value) })}
        />
      </label>
      <Select
        label={text.approval}
        options={approvalOptions}
        value={step.approval ?? none}
        hint={text.approvalHint}
        onChange={(approval) =>
          onChange({ approval: approval === none ? null : (approval as NonNullable<FlowStep['approval']>) })
        }
      />
      <div className="st-form-foot">
        <Button size="sm" variant="quiet" onClick={onRemove}>
          <Trash aria-hidden="true" />
          {text.remove}
        </Button>
        <Button size="sm" onClick={onClose}>
          {text.done}
        </Button>
      </div>
    </fieldset>
  )
}

export function StepList({
  steps,
  anchor,
  actions,
  open,
  onOpen,
  onChange,
  onRemove,
  onAdd,
}: {
  steps: readonly FlowStep[]
  anchor: FlowAnchor
  actions: readonly Action[]
  open: string | null
  onOpen: (key: string | null) => void
  onChange: (key: string, change: Partial<FlowStep>) => void
  onRemove: (key: string) => void
  onAdd: () => void
}) {
  const t = messages.steps
  const add = (
    <button type="button" className="st-add" onClick={onAdd}>
      <Plus aria-hidden="true" />
      {t.add}
    </button>
  )
  if (steps.length === 0) {
    return (
      <div className="st-empty">
        <p>{t.empty}</p>
        {add}
      </div>
    )
  }
  return (
    <div className="st-phases">
      {stepPhases(steps).map((group) => (
        <section key={group.phase} className="st-phase" aria-label={t.phases[anchor][group.phase]}>
          <h3 className="st-phase-title">{t.phases[anchor][group.phase]}</h3>
          <ul className="st-list">
            {group.steps.map((step) => {
              const extras = stepExtras(step)
              const invalid = problemsOf(step).length > 0
              const sub = [step.prepares ?? step.detail, extras.join(' · ')].filter(Boolean).join(' · ')
              return (
                <li key={step.key} className={open === step.key ? 'st-item is-open' : 'st-item'}>
                  <button
                    type="button"
                    className="st-row"
                    aria-expanded={open === step.key}
                    onClick={() => onOpen(open === step.key ? null : step.key)}
                  >
                    <span className="st-when e-num">{Number.isNaN(step.day) ? '—' : dayText(step)}</span>
                    <span
                      className={
                        invalid
                          ? 'st-icon is-invalid'
                          : step.owner === 'agent'
                            ? 'st-icon is-agent'
                            : 'st-icon'
                      }
                    >
                      {invalid ? (
                        <WarningCircle weight="fill" aria-label={t.invalid} />
                      ) : step.owner === 'agent' ? (
                        <AgentMark />
                      ) : (
                        <User aria-hidden="true" />
                      )}
                    </span>
                    <span className="st-body">
                      <b>{step.name || text.newName}</b>
                      {sub ? <small>{sub}</small> : null}
                    </span>
                    <span className="st-meta">
                      <span className={step.owner === 'agent' ? 'st-owner is-agent' : 'st-owner'}>
                        {messages.owners[step.owner]}
                      </span>
                      {step.approval ? (
                        <span className="st-approval">
                          <SealCheck aria-hidden="true" />
                          {messages.approvals[step.approval]}
                        </span>
                      ) : null}
                    </span>
                    <span className="e-visually-hidden">{interpolate(t.edit, { name: step.name })}</span>
                  </button>
                  {open === step.key ? (
                    <StepForm
                      step={step}
                      anchor={anchor}
                      actions={actions}
                      onChange={(change) => onChange(step.key, change)}
                      onRemove={() => onRemove(step.key)}
                      onClose={() => onOpen(null)}
                    />
                  ) : null}
                </li>
              )
            })}
          </ul>
        </section>
      ))}
      {add}
    </div>
  )
}
