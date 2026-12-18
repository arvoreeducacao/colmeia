import { Plus, Trash } from '@phosphor-icons/react'
import { useId } from 'react'
import { type Axis, axes, type ReviewModel } from '../../../../src/reviews/performance/model.js'
import { interpolate } from '../../i18n/format.js'
import { useAutoGrow } from '../../ui/auto-grow.js'
import { Button } from '../../ui/button.js'
import { keyFor } from '../leadership/rubric-edit.js'
import { performanceMessages } from './performance-messages.js'

type Criterion = ReviewModel['criteria'][number]

const text = performanceMessages.form.criteria

export const criteriaLimit = { min: 2, max: 10, name: 60, detail: 300 } as const

export function changeCriterion(model: ReviewModel, key: string, change: Partial<Criterion>): ReviewModel {
  return {
    ...model,
    criteria: model.criteria.map((criterion) =>
      criterion.key === key ? { ...criterion, ...change } : criterion,
    ),
  }
}

export function addCriterion(model: ReviewModel, axis: Axis, name: string): ReviewModel {
  const key = keyFor(
    name,
    model.criteria.map((criterion) => criterion.key),
  )
  return { ...model, criteria: [...model.criteria, { key, name, detail: '', axis }] }
}

export function removeCriterion(model: ReviewModel, key: string): ReviewModel {
  return { ...model, criteria: model.criteria.filter((criterion) => criterion.key !== key) }
}

export function modelProblem(model: ReviewModel): string | null {
  const { criteria } = model
  if (criteria.some((criterion) => !criterion.name.trim())) return text.problems.empty
  for (const axis of axes) {
    if (!criteria.some((criterion) => criterion.axis === axis))
      return interpolate(text.problems.axis, { axis: performanceMessages.axis[axis] })
  }
  if (criteria.length < criteriaLimit.min || criteria.length > criteriaLimit.max) return text.problems.count
  return null
}

function DetailInput({
  id,
  value,
  onChange,
}: {
  id: string
  value: string
  onChange: (value: string) => void
}) {
  const grow = useAutoGrow(value)
  return (
    <textarea
      ref={grow}
      id={id}
      className="pf-crit-input pf-crit-detail"
      rows={1}
      value={value}
      maxLength={criteriaLimit.detail}
      placeholder={text.detail}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.preventDefault()
      }}
      onChange={(event) => onChange(event.target.value.replace(/\s*[\r\n]+\s*/g, ' '))}
    />
  )
}

function AxisCriteria({
  axis,
  model,
  onChange,
}: {
  axis: Axis
  model: ReviewModel
  onChange: (next: ReviewModel) => void
}) {
  const id = useId()
  const criteria = model.criteria.filter((criterion) => criterion.axis === axis)
  const full = model.criteria.length >= criteriaLimit.max
  return (
    <section className="pf-crit-axis" aria-labelledby={`${id}-title`}>
      <h3 className="pf-crit-axis-h" id={`${id}-title`}>
        {performanceMessages.axis[axis]}
        <span className="e-muted e-num">{criteria.length}</span>
      </h3>
      {criteria.length > 0 ? (
        <ol className="e-card pf-crit-list">
          {criteria.map((criterion) => (
            <li key={criterion.key}>
              <div className="pf-crit-text">
                <label className="e-field" htmlFor={`${id}-${criterion.key}-name`}>
                  <span className="e-visually-hidden">{text.name}</span>
                  <input
                    id={`${id}-${criterion.key}-name`}
                    className="pf-crit-input pf-crit-name"
                    value={criterion.name}
                    maxLength={criteriaLimit.name}
                    placeholder={text.name}
                    aria-invalid={!criterion.name.trim()}
                    onChange={(event) =>
                      onChange(changeCriterion(model, criterion.key, { name: event.target.value }))
                    }
                  />
                </label>
                <label className="e-field" htmlFor={`${id}-${criterion.key}-detail`}>
                  <span className="e-visually-hidden">{text.detail}</span>
                  <DetailInput
                    id={`${id}-${criterion.key}-detail`}
                    value={criterion.detail}
                    onChange={(detail) => onChange(changeCriterion(model, criterion.key, { detail }))}
                  />
                </label>
              </div>
              <Button
                size="sm"
                variant="quiet"
                aria-label={interpolate(text.remove, { name: criterion.name || text.name })}
                disabled={criteria.length <= 1}
                onClick={() => onChange(removeCriterion(model, criterion.key))}
              >
                <Trash aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ol>
      ) : null}
      {full ? null : (
        <div>
          <Button size="sm" variant="quiet" onClick={() => onChange(addCriterion(model, axis, text.newName))}>
            <Plus aria-hidden="true" />
            {interpolate(text.add, { axis: performanceMessages.axis[axis].toLowerCase() })}
          </Button>
        </div>
      )}
    </section>
  )
}

export function CriteriaEditor({
  model,
  onChange,
}: {
  model: ReviewModel
  onChange: (next: ReviewModel) => void
}) {
  return (
    <div className="pf-crit">
      {axes.map((axis) => (
        <AxisCriteria key={axis} axis={axis} model={model} onChange={onChange} />
      ))}
      <p className="e-field-hint">{interpolate(text.limits, { max: criteriaLimit.max })}</p>
    </div>
  )
}
