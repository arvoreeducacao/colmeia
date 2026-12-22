import {
  type Announcements,
  closestCenter,
  DndContext,
  type DragEndEvent,
  PointerSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core'
import { arrayMove, SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { ArrowDown, ArrowUp, DotsSixVertical, X } from '@phosphor-icons/react'
import { useEffect, useId, useRef, useState } from 'react'
import { interpolate } from '../../i18n/format.js'
import { Button } from '../../ui/button.js'
import { ChoiceGroup } from '../../ui/choice-group.js'
import { DatePicker } from '../../ui/date-picker.js'
import { Input } from '../../ui/input.js'
import { Select } from '../../ui/select.js'
import { TimeInput } from '../../ui/time-input.js'
import {
  type Challenge,
  type CodingModel,
  type CodingPlan,
  codingModels,
  maxPlannedChallenges,
  maxScheduleDays,
  planBudget,
  planMinutes,
  type RecentPlan,
} from './api/schemas.js'
import { formatDollars } from './coding.js'
import { messages } from './messages.js'
import { draftOf, formatSchedule, scheduleBounds, scheduleOf } from './plan-schedule.js'

const text = messages.coding.plan

export function repeatable(
  plans: readonly RecentPlan[],
  challenges: readonly Challenge[],
  trialId: string,
): RecentPlan[] {
  return plans.filter(
    (plan) =>
      plan.trialId !== trialId &&
      plan.challengeIds.every((id) => challenges.some((challenge) => challenge.id === id)),
  )
}

export function suggestedMinutes(ids: readonly string[], challenges: readonly Challenge[]): number {
  const sum = ids.reduce(
    (all, id) => all + (challenges.find((challenge) => challenge.id === id)?.durationMinutes ?? 0),
    0,
  )
  return Math.min(planMinutes.max, Math.max(planMinutes.min, sum))
}

export function parseMinutes(value: string): number | null {
  const trimmed = value.trim()
  if (!/^\d+$/.test(trimmed)) return null
  const minutes = Number(trimmed)
  return minutes >= planMinutes.min && minutes <= planMinutes.max ? minutes : null
}

export function parseBudget(value: string, max: number = planBudget.max): number | null {
  const normalized = value.trim().replace(',', '.')
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null
  const budget = Number(normalized)
  return budget >= planBudget.min && budget <= max ? budget : null
}

const budgetDraft = (budget: number) => (budget ? String(budget).replace('.', ',') : '')

export const modelLabel = (model: CodingModel | null) => (model ? text.models[model] : text.modelOfChallenge)

const OWN_MODEL = 'challenge'
const modelChoices = codingModels.map((model) => ({ value: model as string, label: text.models[model] }))

export function ownModelLabel(ids: readonly string[], challenges: readonly Challenge[]): string {
  const models = new Set(challenges.filter(({ id }) => ids.includes(id)).map(({ model }) => model))
  const only = models.size === 1 ? codingModels.find((model) => models.has(model)) : undefined
  return only ? interpolate(text.modelOfOne, { model: text.models[only] }) : text.modelOfChallenge
}
export const formatChoices = [
  { id: 'live' as const, label: text.formats.live },
  { id: 'home' as const, label: text.formats.home },
]

const localeChoices = (['pt', 'en'] as const).map((id) => ({ id, label: text.locales[id] }))

export const titleOf = (id: string, challenges: readonly Challenge[]) =>
  challenges.find((challenge) => challenge.id === id)?.title ?? text.gone

type PlanValues = {
  ids: string[]
  minutes: string
  minutesTouched: boolean
  locale: CodingPlan['locale']
  when: ReturnType<typeof draftOf>
  format: CodingPlan['format']
  model: CodingModel | null
  budget: string | null
}

const valuesOf = (plan: CodingPlan | null): PlanValues => ({
  ids: plan?.challengeIds ?? [],
  minutes: plan ? String(plan.minutes) : '',
  minutesTouched: plan !== null,
  locale: plan?.locale ?? 'pt',
  when: draftOf(plan?.scheduledAt ?? null),
  format: plan?.format ?? 'home',
  model: plan?.model ?? null,
  budget: plan?.budgetUsd ? budgetDraft(plan.budgetUsd) : null,
})

export function usePlanDraft(
  initial: CodingPlan | null,
  saved: CodingPlan | null,
  challenges: readonly Challenge[],
  cap: number,
  onEdit?: () => void,
) {
  const [values, setValues] = useState(() => valuesOf(initial))
  const edit = (change: Partial<PlanValues>) => {
    setValues((current) => ({ ...current, ...change }))
    onEdit?.()
  }
  const { ids, minutes, minutesTouched, locale, when, format, model, budget } = values
  const parsedMinutes = parseMinutes(minutes)
  const ownBudget = totalsOf(ids, challenges).budgetUsd
  const byDefault = !budget?.trim()
  const parsedBudget = byDefault ? null : parseBudget(budget, cap)
  const schedule = scheduleOf(when, saved?.scheduledAt ?? null, Date.now())
  const minutesError = minutesTouched && minutes !== '' && parsedMinutes === null
  const budgetError = byDefault ? ownBudget > cap : parsedBudget === null
  const plan: CodingPlan | null =
    ids.length > 0 && parsedMinutes !== null && !budgetError && schedule.problem === null
      ? {
          challengeIds: ids,
          minutes: parsedMinutes,
          locale,
          scheduledAt: schedule.at,
          format,
          model,
          budgetUsd: parsedBudget,
        }
      : null
  return { values, edit, plan, schedule, minutesError, budgetError, ownBudget, cap }
}

export type PlanDraft = ReturnType<typeof usePlanDraft>

export function samePlan(a: CodingPlan, b: CodingPlan): boolean {
  return (
    a.minutes === b.minutes &&
    a.locale === b.locale &&
    a.scheduledAt === b.scheduledAt &&
    a.format === b.format &&
    a.model === b.model &&
    a.budgetUsd === b.budgetUsd &&
    a.challengeIds.length === b.challengeIds.length &&
    a.challengeIds.every((id, index) => b.challengeIds[index] === id)
  )
}

export function totalsOf(ids: readonly string[], challenges: readonly Challenge[]) {
  const chosen = challenges.filter((challenge) => ids.includes(challenge.id))
  return {
    minutes: chosen.reduce((sum, challenge) => sum + challenge.durationMinutes, 0),
    budgetUsd: chosen.reduce((sum, challenge) => sum + challenge.budgetUsd, 0),
  }
}

export function planRows(plan: CodingPlan, challenges: readonly Challenge[]): (readonly [string, string])[] {
  return [
    [text.summary.challenges, String(plan.challengeIds.length)],
    [text.format, text.formats[plan.format]],
    [text.summary.when, plan.scheduledAt ? formatSchedule(plan.scheduledAt) : text.summary.anytime],
    [text.summary.minutes, interpolate(text.duration, { minutes: plan.minutes })],
    [text.locale, text.locales[plan.locale]],
    [text.model, plan.model ? modelLabel(plan.model) : ownModelLabel(plan.challengeIds, challenges)],
    [text.summary.budget, formatDollars(plan.budgetUsd ?? totalsOf(plan.challengeIds, challenges).budgetUsd)],
  ]
}

export function PlanSummary({ rows }: { rows: readonly (readonly [string, string])[] }) {
  return (
    <dl className="rc-plan-summary" aria-label={text.summary.title}>
      {rows.map(([name, value]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd className="e-num">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

function PlanRow({
  id,
  index,
  count,
  challenge,
  disabled,
  onMove,
  onRemove,
}: {
  id: string
  index: number
  count: number
  challenge: Challenge | undefined
  disabled: boolean
  onMove: (from: number, to: number) => void
  onRemove: (id: string) => void
}) {
  const { setNodeRef, setActivatorNodeRef, listeners, transform, transition, isDragging } = useSortable({
    id,
    disabled,
  })
  const title = challenge?.title ?? text.gone
  return (
    <li
      ref={setNodeRef}
      className={`rc-plan-row${isDragging ? ' is-dragging' : ''}`}
      style={{ transform: CSS.Translate.toString(transform), transition }}
    >
      <span
        ref={setActivatorNodeRef}
        className="rc-plan-handle"
        aria-hidden="true"
        title={interpolate(text.drag, { title })}
        {...listeners}
      >
        <DotsSixVertical />
      </span>
      <span className="rc-plan-place e-num">{interpolate(text.place, { number: index + 1 })}</span>
      <span className="rc-plan-name">
        <span className="rc-plan-title">{title}</span>
        {challenge ? (
          <span className="rc-plan-meta e-num">
            {interpolate(text.duration, { minutes: challenge.durationMinutes })}
          </span>
        ) : null}
      </span>
      <span className="rc-plan-actions">
        <Button
          size="sm"
          variant="quiet"
          className="rc-plan-icon"
          disabled={disabled || index === 0}
          data-plan-id={id}
          data-action="up"
          aria-label={interpolate(text.moveUp, { title })}
          onClick={() => onMove(index, index - 1)}
        >
          <ArrowUp aria-hidden="true" />
        </Button>
        <Button
          size="sm"
          variant="quiet"
          className="rc-plan-icon"
          disabled={disabled || index === count - 1}
          data-plan-id={id}
          data-action="down"
          aria-label={interpolate(text.moveDown, { title })}
          onClick={() => onMove(index, index + 1)}
        >
          <ArrowDown aria-hidden="true" />
        </Button>
        <Button
          size="sm"
          variant="quiet"
          className="rc-plan-icon"
          disabled={disabled}
          data-plan-id={id}
          data-action="remove"
          aria-label={interpolate(text.remove, { title })}
          onClick={() => onRemove(id)}
        >
          <X aria-hidden="true" />
        </Button>
      </span>
    </li>
  )
}

export function PlanFields({
  draft,
  challenges,
  setups,
  disabled,
}: {
  draft: PlanDraft
  challenges: readonly Challenge[]
  setups: readonly RecentPlan[]
  disabled: boolean
}) {
  const titleId = useId()
  const minutesId = useId()
  const budgetId = useId()
  const { values, edit, schedule, minutesError, budgetError, ownBudget, cap } = draft
  const { ids, minutes, minutesTouched, locale, when, format, model, budget } = values
  const [notice, setNotice] = useState('')
  const [focus, setFocus] = useState<{ id: string; action: 'up' | 'down' | 'remove' } | 'add' | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }))
  const { minutes: sum } = totalsOf(ids, challenges)
  const hint = ids.length ? text.budgetHint : text.budgetHintEmpty
  const budgetMessage = !budgetError ? hint : budget?.trim() ? text.budgetInvalid : text.budgetOver
  const left = challenges.filter((challenge) => !ids.includes(challenge.id))

  const announcements: Announcements = {
    onDragStart: ({ active }) => interpolate(text.drag, { title: titleOf(String(active.id), challenges) }),
    onDragOver: () => undefined,
    onDragEnd: () => undefined,
    onDragCancel: () => undefined,
  }

  const change = (next: string[]) =>
    edit({
      ids: next,
      ...(minutesTouched ? {} : { minutes: next.length ? String(suggestedMinutes(next, challenges)) : '' }),
    })
  const repeat = (trialId: string) => {
    const plan = setups.find((item) => item.trialId === trialId)
    if (!plan) return
    edit({ ...valuesOf({ ...plan, scheduledAt: null }), when })
    setNotice(text.repeated)
  }
  const move = (from: number, to: number, refocus = true) => {
    if (to < 0 || to >= ids.length) return
    const id = ids[from] as string
    change(arrayMove(ids, from, to))
    setNotice(interpolate(text.moved, { title: titleOf(id, challenges), number: to + 1, total: ids.length }))
    if (refocus) setFocus({ id, action: to < from ? 'up' : 'down' })
  }
  const add = (id: string) => {
    change([...ids, id])
    setNotice(interpolate(text.added, { title: titleOf(id, challenges), number: ids.length + 1 }))
    setFocus('add')
  }
  const remove = (id: string) => {
    const index = ids.indexOf(id)
    const next = ids.filter((item) => item !== id)
    change(next)
    setNotice(interpolate(text.removed, { title: titleOf(id, challenges) }))
    const neighbour = next[index] ?? next[index - 1]
    setFocus(neighbour ? { id: neighbour, action: 'remove' } : 'add')
  }

  useEffect(() => {
    if (!focus || !box.current) return
    const root = box.current
    const target = () => {
      if (focus === 'add') {
        const ups = root.querySelectorAll<HTMLButtonElement>('[data-action="up"]')
        return (
          root.querySelector<HTMLElement>('.rc-plan-add [role="combobox"], .rc-plan-add button') ??
          ups[ups.length - 1]
        )
      }
      const pick = (action: string) =>
        root.querySelector<HTMLButtonElement>(`[data-plan-id="${focus.id}"][data-action="${action}"]`)
      const first = pick(focus.action)
      const other = pick(focus.action === 'up' ? 'down' : 'up')
      return first && !first.disabled ? first : other && !other.disabled ? other : pick('remove')
    }
    const timer = window.setTimeout(() => {
      target()?.focus()
      setFocus(null)
    }, 0)
    return () => window.clearTimeout(timer)
  }, [focus])
  const dragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return
    move(ids.indexOf(String(active.id)), ids.indexOf(String(over.id)), false)
  }

  return (
    <div ref={box} className="rc-plan-form">
      <p className="e-visually-hidden" role="status">
        {notice}
      </p>
      {setups.length > 0 ? (
        <div className="rc-plan-minutes">
          <Select
            className="rc-plan-add"
            label={text.repeat}
            placeholder={text.repeatPlaceholder}
            options={setups.map((plan) => ({
              value: plan.trialId,
              label: interpolate(text.repeatOption, {
                opening: plan.openingTitle,
                titles: plan.challengeIds.map((id) => titleOf(id, challenges)).join(', '),
                minutes: plan.minutes,
                locale: text.locales[plan.locale],
              }),
            }))}
            value={null}
            onChange={repeat}
          />
          <p className="rc-plan-hint">{text.repeatHint}</p>
        </div>
      ) : null}
      {ids.length === 0 ? <p className="rc-plan-note">{text.defaultNote}</p> : null}
      {ids.length > 1 ? (
        <p id={`${titleId}-hint`} className="rc-plan-hint">
          {text.dragHint}
        </p>
      ) : null}
      {ids.length > 0 ? (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={dragEnd}
          accessibility={{ announcements, screenReaderInstructions: { draggable: text.dragHint } }}
        >
          <SortableContext items={ids} strategy={verticalListSortingStrategy}>
            <ol
              className="rc-plan-list"
              aria-label={text.listLabel}
              aria-describedby={ids.length > 1 ? `${titleId}-hint` : undefined}
            >
              {ids.map((id, index) => (
                <PlanRow
                  key={id}
                  id={id}
                  index={index}
                  count={ids.length}
                  challenge={challenges.find((challenge) => challenge.id === id)}
                  disabled={disabled}
                  onMove={move}
                  onRemove={remove}
                />
              ))}
            </ol>
          </SortableContext>
        </DndContext>
      ) : null}
      {challenges.length === 0 ? (
        <p className="rc-plan-note">{text.noChallenges}</p>
      ) : ids.length >= maxPlannedChallenges ? (
        <p className="rc-plan-hint">{interpolate(text.max, { max: maxPlannedChallenges })}</p>
      ) : left.length === 0 ? (
        <p className="rc-plan-hint">{text.noneLeft}</p>
      ) : (
        <Select
          className="rc-plan-add"
          label={text.add}
          placeholder={text.addPlaceholder}
          searchable={left.length > 6}
          options={left.map((challenge) => ({
            value: challenge.id,
            label: `${challenge.title} · ${interpolate(text.duration, { minutes: challenge.durationMinutes })}`,
          }))}
          value={null}
          onChange={add}
        />
      )}
      <div className="rc-plan-minutes">
        <label htmlFor={minutesId} className="rc-plan-label">
          {text.minutes}
        </label>
        <Input
          id={minutesId}
          className="rc-plan-minutes-input e-num"
          inputMode="numeric"
          autoComplete="off"
          maxLength={3}
          value={minutes}
          aria-invalid={minutesError || undefined}
          aria-describedby={`${minutesId}-hint`}
          onChange={(event) => {
            edit({ minutes: event.target.value, minutesTouched: true })
          }}
        />
        <p id={`${minutesId}-hint`} className={minutesError ? 'rc-plan-hint rc-error' : 'rc-plan-hint'}>
          {minutesError
            ? interpolate(text.minutesInvalid, planMinutes)
            : sum > 0
              ? interpolate(text.minutesHint, { ...planMinutes, sum })
              : interpolate(text.minutesRange, planMinutes)}
        </p>
      </div>
      <div className="rc-plan-minutes">
        <span className="rc-plan-label" aria-hidden="true">
          {text.locale}
        </span>
        <ChoiceGroup
          label={text.locale}
          choices={localeChoices}
          value={locale}
          onChange={(next) => {
            edit({ locale: next })
          }}
        />
        <p className="rc-plan-hint">{text.localeHint}</p>
      </div>
      <fieldset className="rc-plan-when">
        <legend className="rc-plan-label">{text.schedule}</legend>
        <div className="rc-plan-when-fields">
          <DatePicker
            label={text.date}
            hideLabel
            value={when.date}
            {...scheduleBounds(Date.now())}
            onChange={(date) => {
              edit({ when: { ...when, date } })
            }}
          />
          <TimeInput
            label={text.time}
            hideLabel
            value={when.time}
            onChange={(time) => {
              edit({ when: { ...when, time } })
            }}
          />
        </div>
        <p className={schedule.problem ? 'rc-plan-hint rc-error' : 'rc-plan-hint'}>
          {schedule.problem === 'half'
            ? text.scheduleHalf
            : schedule.problem === 'range'
              ? interpolate(text.scheduleRange, { days: maxScheduleDays })
              : text.scheduleHint}
        </p>
      </fieldset>
      <div className="rc-plan-minutes">
        <span className="rc-plan-label" aria-hidden="true">
          {text.format}
        </span>
        <ChoiceGroup
          label={text.format}
          choices={formatChoices}
          value={format}
          onChange={(next) => {
            edit({ format: next })
          }}
        />
        <p className="rc-plan-hint">{text.formatHints[format]}</p>
      </div>
      <div className="rc-plan-minutes">
        <Select
          className="rc-plan-add"
          label={text.model}
          options={[{ value: OWN_MODEL, label: ownModelLabel(ids, challenges) }, ...modelChoices]}
          value={model ?? OWN_MODEL}
          onChange={(next) => {
            edit({ model: codingModels.find((item) => item === next) ?? null })
          }}
        />
      </div>
      <div className="rc-plan-minutes">
        <label htmlFor={budgetId} className="rc-plan-label">
          {text.budget}
        </label>
        <Input
          id={budgetId}
          className="rc-plan-minutes-input e-num"
          inputMode="decimal"
          autoComplete="off"
          maxLength={5}
          value={budget ?? budgetDraft(ownBudget)}
          aria-invalid={budgetError || undefined}
          aria-describedby={`${budgetId}-hint`}
          onChange={(event) => {
            edit({ budget: event.target.value })
          }}
          onBlur={() => {
            if (budget?.trim() === '') edit({ budget: null })
          }}
        />
        <p id={`${budgetId}-hint`} className={budgetError ? 'rc-plan-hint rc-error' : 'rc-plan-hint'}>
          {interpolate(budgetMessage, {
            min: formatDollars(planBudget.min),
            max: formatDollars(cap),
            sum: formatDollars(ownBudget),
          })}
        </p>
      </div>
    </div>
  )
}
