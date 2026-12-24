import { ArrowDown, ArrowUp, Phone, Plus, X } from '@phosphor-icons/react'
import { type FormEvent, useCallback, useEffect, useState } from 'react'
import { interpolate, plural } from '../../i18n/format.js'
import { pageTitle } from '../../shell/page-header.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { useUrlFilters } from '../../ui/list-link.js'
import { ModelHead } from '../../ui/model-head.js'
import { Select } from '../../ui/select.js'
import type { CallExerciseEntry, CallPlan, OpeningCallPlan, Scenario } from './api/schemas.js'
import { CallHeader, CallNav, scenariosPath } from './call-nav.js'
import { Field } from './challenges-page.js'
import { messages } from './messages.js'
import { BoardLoading, LoadError, useRecruiting } from './recruiting-context.js'
import { useLoader } from './use-loader.js'

const text = messages.callPlan
const MAX_CALLS = 3
const MAX_PITCH = 1500
const DEFAULT_DAYS = 7

export type CallPlanData = {
  openings: OpeningCallPlan[]
  scenarios: Scenario[]
  exercises: CallExerciseEntry[]
}

export function startingPlan(opening: OpeningCallPlan, data: Omit<CallPlanData, 'openings'>): CallPlan {
  return (
    opening.plan ?? {
      scenarioIds: data.scenarios.slice(0, MAX_CALLS).map((scenario) => scenario.id),
      exerciseId: data.exercises[0]?.id ?? null,
      pitch: null,
      inviteDays: DEFAULT_DAYS,
    }
  )
}

export function movedCall(ids: readonly string[], from: number, to: number): string[] {
  const next = [...ids]
  const [moved] = next.splice(from, 1)
  if (moved !== undefined) next.splice(to, 0, moved)
  return next
}

function Calls({
  ids,
  scenarios,
  error,
  onChange,
}: {
  ids: readonly string[]
  scenarios: readonly Scenario[]
  error: string | null
  onChange: (ids: string[]) => void
}) {
  const left = scenarios.filter((scenario) => !ids.includes(scenario.id))
  return (
    <fieldset className="rc-call-plan-calls">
      <legend className="rc-plan-heading">{text.calls}</legend>
      <p className={error ? 'rc-error' : 'rc-plan-hint'} role={error ? 'alert' : undefined}>
        {error ?? interpolate(text.callsHint, { max: MAX_CALLS })}
      </p>
      <ol className="rc-plan-list">
        {ids.map((id, index) => {
          const scenario = scenarios.find((entry) => entry.id === id)
          const number = index + 1
          return (
            <li key={id} className="rc-plan-row">
              <span className="rc-plan-place e-num">{number}</span>
              <span className="rc-plan-name">
                <span className="rc-plan-title">{scenario?.title ?? text.gone}</span>
                {scenario ? (
                  <span className="rc-plan-meta">
                    {scenario.personaName}, {scenario.personaRole} ·{' '}
                    {messages.scenarios.difficulties[scenario.difficulty]} ·{' '}
                    {plural(scenario.estimatedMinutes, messages.scenarios.minutes)}
                  </span>
                ) : null}
              </span>
              <span className="rc-plan-actions">
                <Button
                  size="sm"
                  variant="quiet"
                  className="rc-plan-icon"
                  disabled={index === 0}
                  aria-label={interpolate(text.moveUp, { number })}
                  onClick={() => onChange(movedCall(ids, index, index - 1))}
                >
                  <ArrowUp aria-hidden="true" />
                </Button>
                <Button
                  size="sm"
                  variant="quiet"
                  className="rc-plan-icon"
                  disabled={index === ids.length - 1}
                  aria-label={interpolate(text.moveDown, { number })}
                  onClick={() => onChange(movedCall(ids, index, index + 1))}
                >
                  <ArrowDown aria-hidden="true" />
                </Button>
                <Button
                  size="sm"
                  variant="quiet"
                  className="rc-plan-icon"
                  aria-label={interpolate(text.removeCall, { number })}
                  onClick={() => onChange(ids.filter((entry) => entry !== id))}
                >
                  <X aria-hidden="true" />
                </Button>
              </span>
            </li>
          )
        })}
      </ol>
      {ids.length < MAX_CALLS && left.length > 0 ? (
        <Select
          label={text.addCall}
          hideLabel
          className="rc-plan-add"
          value=""
          options={[
            { value: '', label: text.addCall },
            ...left.map((scenario) => ({ value: scenario.id, label: scenario.title })),
          ]}
          onChange={(id) => {
            if (id) onChange([...ids, id])
          }}
        />
      ) : null}
    </fieldset>
  )
}

export function CallPlanForm({
  opening,
  scenarios,
  exercises,
  onSave,
}: {
  opening: OpeningCallPlan
  scenarios: readonly Scenario[]
  exercises: readonly CallExerciseEntry[]
  onSave: (plan: CallPlan) => Promise<void>
}) {
  const start = startingPlan(opening, { scenarios: [...scenarios], exercises: [...exercises] })
  const [ids, setIds] = useState(start.scenarioIds)
  const [exerciseId, setExerciseId] = useState(start.exerciseId ?? '')
  const [pitch, setPitch] = useState(start.pitch ?? '')
  const [days, setDays] = useState(String(start.inviteDays))
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'invalid' | 'failed'>('idle')
  const known = ids.filter((id) => scenarios.some((scenario) => scenario.id === id))
  const inviteDays = /^\d{1,2}$/.test(days.trim()) ? Number(days) : 0
  const daysError = inviteDays < 1 || inviteDays > 30 ? text.invalid.days : undefined
  const callsError = known.length === 0 ? text.invalid.calls : null
  const change =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      set(value)
      setState('idle')
    }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (daysError || callsError) {
      setState('invalid')
      return
    }
    setState('saving')
    onSave({
      scenarioIds: known,
      exerciseId: exercises.some((exercise) => exercise.id === exerciseId) ? exerciseId : null,
      pitch: pitch.trim() || null,
      inviteDays,
    }).then(
      () => setState('saved'),
      () => setState('failed'),
    )
  }

  return (
    <form className="rc-call-plan" onSubmit={submit} noValidate>
      {opening.plan ? null : <p className="rc-plan-note">{text.standard}</p>}
      <Calls
        ids={ids}
        scenarios={scenarios}
        error={state === 'invalid' ? callsError : null}
        onChange={change(setIds)}
      />
      <div className="rc-call-plan-rest">
        <Select
          label={text.exercise}
          value={exerciseId}
          className="rc-plan-add"
          options={[
            { value: '', label: text.noExercise },
            ...exercises.map((exercise) => ({ value: exercise.id, label: exercise.title })),
          ]}
          onChange={change(setExerciseId)}
        />
        <Field
          label={text.pitch}
          name="pitch"
          hint={text.pitchHint}
          value={pitch}
          multiline
          rows={4}
          maxLength={MAX_PITCH}
          onChange={change(setPitch)}
        />
        <div className="rc-call-plan-days">
          <Field
            label={text.days}
            name="inviteDays"
            hint={text.daysHint}
            value={days}
            inputMode="numeric"
            maxLength={2}
            error={state === 'invalid' ? daysError : undefined}
            onChange={change(setDays)}
          />
        </div>
      </div>
      <div className="rc-guidance-actions">
        <Button type="submit" variant="primary" disabled={state === 'saving'}>
          {state === 'saving' ? text.saving : text.save}
        </Button>
        <p className={state === 'failed' ? 'rc-error' : 'rc-box-note'} role="status">
          {state === 'saved'
            ? `${text.saved} ${text.keeps}`
            : state === 'failed'
              ? messages.actionFailed
              : text.keeps}
        </p>
      </div>
    </form>
  )
}

export function CallPlanView({
  data,
  openingId,
  onOpening,
  onSave,
}: {
  data: CallPlanData
  openingId: string
  onOpening: (id: string) => void
  onSave: (openingId: string, plan: CallPlan) => Promise<void>
}) {
  const { openings, scenarios, exercises } = data
  const chosen = openings.find((opening) => opening.openingId === openingId) ?? openings[0]
  return (
    <div className="e-body rc-board">
      <ModelHead
        eyebrow={messages.callBoard.nav.title}
        title={text.title}
        summary={text.summary}
        actions={
          chosen ? (
            <Select
              label={text.opening}
              hideLabel
              value={chosen.openingId}
              options={openings.map((opening) => ({ value: opening.openingId, label: opening.title }))}
              onChange={onOpening}
            />
          ) : null
        }
      />
      <CallNav place="plan" />
      {!chosen ? (
        <EmptyState
          icon={Phone}
          title={text.empty.title}
          text={text.empty.text}
          action={<ButtonLink to="/openings">{text.empty.action}</ButtonLink>}
        />
      ) : scenarios.length === 0 ? (
        <EmptyState
          icon={Plus}
          title={text.noScenarios.title}
          text={text.noScenarios.text}
          action={<ButtonLink to={scenariosPath}>{text.noScenarios.action}</ButtonLink>}
        />
      ) : (
        <CallPlanForm
          key={chosen.openingId}
          opening={chosen}
          scenarios={scenarios}
          exercises={exercises}
          onSave={(plan) => onSave(chosen.openingId, plan)}
        />
      )}
    </div>
  )
}

export function CallPlanPage() {
  const { client } = useRecruiting()
  const load = useCallback(async (): Promise<CallPlanData> => {
    const [openings, scenarios, exercises] = await Promise.all([
      client.listCallPlans(),
      client.listScenarios(),
      client.listCallExercises(),
    ])
    return { openings, scenarios, exercises }
  }, [client])
  const { state, reload, replace } = useLoader(load)
  const [filters, changeFilters] = useUrlFilters({ opening: '' })

  useEffect(() => {
    document.title = pageTitle(text.title)
  }, [])

  return (
    <>
      <CallHeader place="plan" />
      {state.status === 'loading' ? (
        <BoardLoading eyebrow={messages.callBoard.nav.title} title={text.title} shape="split" tabs rows={3} />
      ) : state.status === 'error' ? (
        <LoadError onRetry={reload} />
      ) : (
        <CallPlanView
          data={state.data}
          openingId={filters.opening}
          onOpening={(opening) => changeFilters({ opening })}
          onSave={async (openingId, plan) => {
            const saved = await client.saveCallPlan(openingId, plan)
            replace({
              ...state.data,
              openings: state.data.openings.map((opening) =>
                opening.openingId === openingId ? { ...opening, plan: saved } : opening,
              ),
            })
          }}
        />
      )}
    </>
  )
}
