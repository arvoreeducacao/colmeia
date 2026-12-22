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
import { ArrowDown, ArrowUp, DotsSixVertical, LockKey, X } from '@phosphor-icons/react'
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { ApiError } from '../../api/fetch-json.js'
import { interpolate } from '../../i18n/format.js'
import { Button } from '../../ui/button.js'
import { ChoiceGroup } from '../../ui/choice-group.js'
import { DatePicker } from '../../ui/date-picker.js'
import { Input } from '../../ui/input.js'
import { Select } from '../../ui/select.js'
import { TimeInput } from '../../ui/time-input.js'
import type { RecruitingClient } from './api/client.js'
import {
  type Challenge,
  type CodingAttempt,
  type CodingModel,
  type CodingPlan,
  type CodingTrial,
  codingModels,
  maxPlannedChallenges,
  maxScheduleDays,
  planBudget,
  planMinutes,
  type RecentPlan,
} from './api/schemas.js'
import { formatDollars } from './coding.js'
import { CodingNoticeButton } from './coding-notice.js'
import { messages } from './messages.js'
import { draftOf, formatSchedule, scheduleBounds, scheduleOf } from './plan-schedule.js'
import { useLoader } from './use-loader.js'

const text = messages.coding.plan

export type PlanClient = Pick<
  RecruitingClient,
  'listChallenges' | 'setCodingPlan' | 'listRecentPlans' | 'previewCodingNotice' | 'sendCodingNotice'
>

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

export type ChallengeGroup = { position: number; title: string | null; attempts: CodingAttempt[] }

export function challengeGroups(attempts: readonly CodingAttempt[]): ChallengeGroup[] {
  const groups = new Map<number, ChallengeGroup>()
  for (const attempt of attempts) {
    const group = groups.get(attempt.position) ?? { position: attempt.position, title: null, attempts: [] }
    group.attempts.push(attempt)
    group.title = group.title ?? attempt.challengeTitle
    groups.set(attempt.position, group)
  }
  return [...groups.values()].sort((a, b) => a.position - b.position)
}

export function plannedTotal(attempts: readonly CodingAttempt[], plan: CodingPlan | null): number {
  const reached = attempts.reduce((top, attempt) => Math.max(top, attempt.position + 1), 0)
  return Math.max(plan?.challengeIds.length ?? 1, reached, 1)
}

export function trialScore(
  attempts: readonly CodingAttempt[],
  total: number,
): { score: number; done: number } | null {
  const latest = new Map<number, number>()
  for (const attempt of attempts) {
    if (attempt.status !== 'done' || attempt.score === null) continue
    latest.set(attempt.position, attempt.score)
  }
  if (latest.size === 0) return null
  const sum = [...latest.values()].reduce((all, value) => all + value, 0)
  return { score: Math.round((sum / total) * 10) / 10, done: latest.size }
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

export function parseBudget(value: string): number | null {
  const normalized = value.trim().replace(',', '.')
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null
  const budget = Number(normalized)
  return budget >= planBudget.min && budget <= planBudget.max ? budget : null
}

const budgetDraft = (budget: number | null | undefined) => (budget ? String(budget).replace('.', ',') : '')

export const modelLabel = (model: CodingModel | null) => (model ? text.models[model] : text.modelOfChallenge)

const OWN_MODEL = 'challenge'
const modelOptions = [
  { value: OWN_MODEL, label: text.modelOfChallenge },
  ...codingModels.map((model) => ({ value: model as string, label: text.models[model] })),
]
const formatChoices = [
  { value: 'live' as const, label: text.formats.live },
  { value: 'home' as const, label: text.formats.home },
]

function PlanSummary({ rows }: { rows: readonly [string, string][] }) {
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

export function planLocked(trial: Pick<CodingTrial, 'status' | 'started'>): boolean {
  return trial.status !== 'invited' || trial.started
}

const localeChoices = (['pt', 'en'] as const).map((id) => ({ id, label: text.locales[id] }))

type SaveState = 'idle' | 'saving' | 'saved' | 'failed' | 'started' | 'unpublished'

const titleOf = (id: string, challenges: readonly Challenge[]) =>
  challenges.find((challenge) => challenge.id === id)?.title ?? text.gone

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

function LockedPlan({
  plan,
  challenges,
  expired,
}: {
  plan: CodingPlan | null
  challenges: readonly Challenge[]
  expired: boolean
}) {
  if (!plan) return <p className="rc-plan-note">{expired ? text.expired : text.lockedDefault}</p>
  return (
    <>
      <p className="rc-plan-note">
        <LockKey aria-hidden="true" />
        {expired ? text.expired : text.locked}
      </p>
      <ol className="rc-plan-list" aria-label={text.listLabel}>
        {plan.challengeIds.map((id, index) => (
          <li key={id} className="rc-plan-row">
            <span className="rc-plan-place e-num">{interpolate(text.place, { number: index + 1 })}</span>
            <span className="rc-plan-name">
              <span className="rc-plan-title">{titleOf(id, challenges)}</span>
            </span>
          </li>
        ))}
      </ol>
      <p className="rc-plan-total e-num">{interpolate(text.totalLocked, { minutes: plan.minutes })}</p>
      <p className="rc-plan-hint">{interpolate(text.localeLocked, { locale: text.locales[plan.locale] })}</p>
      <p className="rc-plan-hint">
        {interpolate(text.termsLocked, {
          format: text.formats[plan.format],
          model: modelLabel(plan.model),
          budget: plan.budgetUsd ? formatDollars(plan.budgetUsd) : text.budgetOfChallenges,
        })}
      </p>
      {plan.scheduledAt ? (
        <p className="rc-plan-hint">
          {interpolate(text.scheduleLocked, { when: formatSchedule(plan.scheduledAt) })}
        </p>
      ) : null}
    </>
  )
}

export function CodingPlanSection({
  applicationId,
  trial,
  client,
  onSaved,
}: {
  applicationId: string
  trial: CodingTrial
  client: PlanClient
  onSaved?: (plan: CodingPlan) => void
}) {
  const titleId = useId()
  const minutesId = useId()
  const budgetId = useId()
  const fetchChallenges = useCallback(
    () => Promise.all([client.listChallenges('active'), client.listRecentPlans().catch(() => [])]),
    [client],
  )
  const { state, reload } = useLoader(fetchChallenges)
  const [saved, setSaved] = useState<CodingPlan | null>(trial.plan)
  const [ids, setIds] = useState<string[]>(trial.plan?.challengeIds ?? [])
  const [minutes, setMinutes] = useState(trial.plan ? String(trial.plan.minutes) : '')
  const [minutesTouched, setMinutesTouched] = useState(trial.plan !== null)
  const [locale, setLocale] = useState(trial.plan?.locale ?? 'pt')
  const [when, setWhen] = useState(() => draftOf(trial.plan?.scheduledAt ?? null))
  const [format, setFormat] = useState(trial.plan?.format ?? 'home')
  const [model, setModel] = useState<CodingModel | null>(trial.plan?.model ?? null)
  const [budget, setBudget] = useState(() => budgetDraft(trial.plan?.budgetUsd))
  const [save, setSave] = useState<SaveState>('idle')
  const [startedMeanwhile, setStartedMeanwhile] = useState(false)
  const [notice, setNotice] = useState('')
  const [focus, setFocus] = useState<{ id: string; action: 'up' | 'down' | 'remove' } | 'add' | null>(null)
  const box = useRef<HTMLElement>(null)
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }))
  const [challenges, plans] = state.status === 'ready' ? state.data : [[], []]
  const setups = repeatable(plans, challenges, trial.id)
  const locked = planLocked(trial) || startedMeanwhile

  const announcements: Announcements = {
    onDragStart: ({ active }) => interpolate(text.drag, { title: titleOf(String(active.id), challenges) }),
    onDragOver: () => undefined,
    onDragEnd: () => undefined,
    onDragCancel: () => undefined,
  }

  const change = (next: string[]) => {
    setIds(next)
    setSave('idle')
    if (!minutesTouched) setMinutes(next.length ? String(suggestedMinutes(next, challenges)) : '')
  }
  const repeat = (trialId: string) => {
    const plan = setups.find((item) => item.trialId === trialId)
    if (!plan) return
    setIds(plan.challengeIds)
    setMinutes(String(plan.minutes))
    setMinutesTouched(true)
    setLocale(plan.locale)
    setFormat(plan.format)
    setModel(plan.model)
    setBudget(budgetDraft(plan.budgetUsd))
    setSave('idle')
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

  const parsedMinutes = parseMinutes(minutes)
  const schedule = scheduleOf(when, saved?.scheduledAt ?? null, Date.now())
  const minutesError = minutesTouched && minutes !== '' && parsedMinutes === null
  const parsedBudget = parseBudget(budget)
  const budgetError = budget.trim() !== '' && parsedBudget === null
  const unchanged =
    saved !== null &&
    saved.minutes === parsedMinutes &&
    saved.locale === locale &&
    saved.scheduledAt === schedule.at &&
    saved.format === format &&
    saved.model === model &&
    saved.budgetUsd === parsedBudget &&
    saved.challengeIds.length === ids.length &&
    saved.challengeIds.every((id, index) => ids[index] === id)
  const dirty = saved ? !unchanged : ids.length > 0 || Boolean(when.date || when.time)
  const canSave =
    !locked &&
    ids.length > 0 &&
    parsedMinutes !== null &&
    !budgetError &&
    schedule.problem === null &&
    !unchanged &&
    save !== 'saving'
  const sum = ids.reduce(
    (all, id) => all + (challenges.find((challenge) => challenge.id === id)?.durationMinutes ?? 0),
    0,
  )
  const ownBudget = ids.reduce(
    (all, id) => all + (challenges.find((challenge) => challenge.id === id)?.budgetUsd ?? 0),
    0,
  )
  const left = challenges.filter((challenge) => !ids.includes(challenge.id))

  const submit = () => {
    if (!canSave || parsedMinutes === null) return
    setSave('saving')
    client
      .setCodingPlan(trial.id, {
        challengeIds: ids,
        minutes: parsedMinutes,
        locale,
        scheduledAt: schedule.at,
        format,
        model,
        budgetUsd: parsedBudget,
      })
      .then(
        (plan) => {
          setSaved(plan)
          setSave('saved')
          onSaved?.(plan)
        },
        (error: unknown) => {
          if (error instanceof ApiError && error.status === 409) {
            setStartedMeanwhile(true)
            setSave('started')
            return
          }
          setSave(error instanceof ApiError && error.status === 422 ? 'unpublished' : 'failed')
        },
      )
  }

  return (
    <section ref={box} className="rc-plan" aria-labelledby={titleId}>
      <header className="rc-plan-head">
        <h2 id={titleId} className="rc-plan-heading">
          {text.title}
        </h2>
        <p className="rc-plan-intro">{text.intro}</p>
      </header>
      <p className="e-visually-hidden" role="status">
        {notice}
      </p>
      {state.status === 'loading' ? (
        <div className="rc-plan-bone" role="status" aria-busy="true">
          <i className="sk-bone" />
          <i className="sk-bone" />
          <span className="e-visually-hidden">{text.loading}</span>
        </div>
      ) : state.status === 'error' ? (
        <p className="rc-plan-note" role="alert">
          {text.loadFailed}
          <Button size="sm" onClick={reload}>
            {text.retry}
          </Button>
        </p>
      ) : locked ? (
        <>
          {save === 'started' ? (
            <p className="rc-error" role="alert">
              {text.started}
            </p>
          ) : null}
          <LockedPlan
            plan={saved}
            challenges={challenges}
            expired={trial.status === 'expired' && !trial.started && !startedMeanwhile}
          />
        </>
      ) : (
        <form
          className="rc-plan-form"
          onSubmit={(event) => {
            event.preventDefault()
            submit()
          }}
        >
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
                      disabled={save === 'saving'}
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
                setMinutes(event.target.value)
                setMinutesTouched(true)
                setSave('idle')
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
                setLocale(next)
                setSave('idle')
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
                  setWhen((current) => ({ ...current, date }))
                  setSave('idle')
                }}
              />
              <TimeInput
                label={text.time}
                hideLabel
                value={when.time}
                onChange={(time) => {
                  setWhen((current) => ({ ...current, time }))
                  setSave('idle')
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
                setFormat(next)
                setSave('idle')
              }}
            />
            <p className="rc-plan-hint">{text.formatHints[format]}</p>
          </div>
          <div className="rc-plan-minutes">
            <Select
              className="rc-plan-add"
              label={text.model}
              options={modelOptions}
              value={model ?? OWN_MODEL}
              onChange={(next) => {
                setModel(codingModels.find((item) => item === next) ?? null)
                setSave('idle')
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
              value={budget}
              aria-invalid={budgetError || undefined}
              aria-describedby={`${budgetId}-hint`}
              onChange={(event) => {
                setBudget(event.target.value)
                setSave('idle')
              }}
            />
            <p id={`${budgetId}-hint`} className={budgetError ? 'rc-plan-hint rc-error' : 'rc-plan-hint'}>
              {interpolate(budgetError ? text.budgetInvalid : text.budgetHint, {
                min: formatDollars(planBudget.min),
                max: formatDollars(planBudget.max),
                sum: formatDollars(ownBudget),
              })}
            </p>
          </div>
          {ids.length > 0 && parsedMinutes !== null && !budgetError && !schedule.problem ? (
            <PlanSummary
              rows={[
                [text.summary.challenges, String(ids.length)],
                [text.format, text.formats[format]],
                [text.summary.when, schedule.at ? formatSchedule(schedule.at) : text.summary.anytime],
                [text.summary.minutes, interpolate(text.duration, { minutes: parsedMinutes })],
                [text.locale, text.locales[locale]],
                [text.model, modelLabel(model)],
                [text.summary.budget, formatDollars(parsedBudget ?? ownBudget)],
              ]}
            />
          ) : null}
          <div className="rc-plan-foot">
            <Button type="submit" variant="primary" disabled={!canSave}>
              {save === 'saving' ? text.saving : text.save}
            </Button>
            <CodingNoticeButton
              applicationId={applicationId}
              client={client}
              label={text.notify}
              disabled={dirty || save === 'saving'}
            />
            {dirty && ids.length > 0 ? <span className="rc-plan-status">{text.notifySave}</span> : null}
            <span className="rc-plan-status" role="status">
              {save === 'saved' ? text.saved : null}
            </span>
            {ids.length === 0 ? (
              <span className="rc-plan-status">{saved ? text.emptySaved : text.empty}</span>
            ) : null}
          </div>
          {save === 'failed' || save === 'unpublished' ? (
            <p className="rc-error" role="alert">
              {save === 'failed' ? text.failed : text.unpublished}
            </p>
          ) : null}
        </form>
      )}
    </section>
  )
}
