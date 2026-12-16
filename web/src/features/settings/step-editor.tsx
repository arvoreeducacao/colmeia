import { PencilSimple, SealCheck, Trash, User } from '@phosphor-icons/react'
import { useEffect, useId, useState } from 'react'
import { interpolate } from '../../i18n/format.js'
import { Button } from '../../ui/button.js'
import { Checkbox } from '../../ui/checkbox.js'
import { Select } from '../../ui/select.js'
import type { FlowStep } from './api.js'
import { dayText, problemsOf, stepExtras } from './definition.js'
import { messages } from './messages.js'

const text = messages.step
const none = 'none'

export type Action = { key: string; name: string }

export function AgentMark() {
  return (
    <span className="st-swarm" aria-hidden="true">
      <i />
      <i />
      <i />
    </span>
  )
}

function Owner({ owner }: { owner: FlowStep['owner'] }) {
  return (
    <span className="st-owner">
      {owner === 'agent' ? <AgentMark /> : <User aria-hidden="true" />}
      {messages.owners[owner]}
    </span>
  )
}

function StepForm({
  step,
  actions,
  onChange,
  onRemove,
  onClose,
}: {
  step: FlowStep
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
        <input
          id={`${id}-name`}
          className="st-input"
          value={step.name}
          maxLength={80}
          onChange={(event) => onChange({ name: event.target.value })}
        />
      </label>
      <label className="e-field" htmlFor={`${id}-detail`}>
        <span className="e-label">{text.detail}</span>
        <input
          id={`${id}-detail`}
          className="st-input"
          value={step.detail ?? ''}
          maxLength={160}
          onChange={(event) => onChange({ detail: optional(event.target.value) })}
        />
      </label>
      <div className="e-field">
        <label className="e-label" htmlFor={`${id}-day`}>
          {text.day}
        </label>
        <input
          id={`${id}-day`}
          className="st-input st-day"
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
          {problems.includes('day') ? text.dayInvalid : text.dayHint}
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
        <input
          id={`${id}-prepares`}
          className="st-input"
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

export function StepsTable({
  steps,
  actions,
  open,
  onOpen,
  onChange,
  onRemove,
  onAdd,
}: {
  steps: readonly FlowStep[]
  actions: readonly Action[]
  open: string | null
  onOpen: (key: string | null) => void
  onChange: (key: string, change: Partial<FlowStep>) => void
  onRemove: (key: string) => void
  onAdd: () => void
}) {
  const t = messages.steps
  return (
    <div className="st-tbl-wrap">
      <table className="e-tbl st-tbl">
        <caption className="e-visually-hidden">{t.caption}</caption>
        <thead>
          <tr>
            <th scope="col" className="st-col-when">
              {t.when}
            </th>
            <th scope="col">{t.step}</th>
            <th scope="col" className="st-col-owner">
              {t.owner}
            </th>
            <th scope="col">{t.prepares}</th>
          </tr>
        </thead>
        <tbody>
          {steps.map((step) => {
            const extras = stepExtras(step)
            const invalid = problemsOf(step).length > 0
            return [
              <tr key={step.key} className={invalid ? 'st-row st-invalid' : 'st-row'}>
                <td className="st-col-when st-when e-num">{Number.isNaN(step.day) ? '—' : dayText(step)}</td>
                <td>
                  <button
                    type="button"
                    className="st-edit"
                    aria-expanded={open === step.key}
                    onClick={() => onOpen(open === step.key ? null : step.key)}
                  >
                    <b>{step.name || text.newName}</b>
                    <PencilSimple aria-hidden="true" />
                    <span className="e-visually-hidden">{interpolate(t.edit, { name: step.name })}</span>
                  </button>
                  {step.detail ? <small>{step.detail}</small> : null}
                </td>
                <td className="st-col-owner">
                  <Owner owner={step.owner} />
                </td>
                <td>
                  <span className="st-prepares">
                    {step.prepares ? <small>{step.prepares}</small> : null}
                    {extras.length ? <small>{extras.join(' · ')}</small> : null}
                    {step.approval ? (
                      <span className="st-approval">
                        <SealCheck aria-hidden="true" />
                        {messages.approvals[step.approval]}
                      </span>
                    ) : null}
                  </span>
                </td>
              </tr>,
              open === step.key ? (
                <tr key={`${step.key}-form`} className="st-form-row">
                  <td colSpan={4}>
                    <StepForm
                      step={step}
                      actions={actions}
                      onChange={(change) => onChange(step.key, change)}
                      onRemove={() => onRemove(step.key)}
                      onClose={() => onOpen(null)}
                    />
                  </td>
                </tr>
              ) : null,
            ]
          })}
        </tbody>
      </table>
      <button type="button" className="st-add" onClick={onAdd}>
        + {t.add}
      </button>
    </div>
  )
}
