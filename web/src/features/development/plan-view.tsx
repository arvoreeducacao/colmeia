import { Trash } from '@phosphor-icons/react'
import { useState } from 'react'
import type { PlanContent } from '../../../../src/development/model.js'
import { formatCalendarDate, interpolate } from '../../i18n/format.js'
import { AiTag } from '../../ui/ai.js'
import { Avatar } from '../../ui/avatar.js'
import { Button } from '../../ui/button.js'
import { Checkbox } from '../../ui/checkbox.js'
import { DatePicker } from '../../ui/date-picker.js'
import { Input, Textarea } from '../../ui/input.js'
import { localToday } from '../people/format.js'
import {
  approvePlan,
  closePlan,
  contentOf,
  DevelopmentRequestError,
  markAction,
  type Plan,
  type PlanActionView,
  savePlan,
} from './api.js'
import { developmentMessages } from './messages.js'

const text = developmentMessages.plan

export function requestError(error: unknown): string {
  if (error instanceof DevelopmentRequestError && error.code && error.code in text.failure) {
    return text.failure[error.code as keyof typeof text.failure]
  }
  return text.failure.generic
}

const shortMoment = (value: string) => formatCalendarDate(value.slice(0, 10))

function ActionRow({
  action,
  editing,
  late,
  canMark,
  busy,
  onMark,
  onChange,
  onRemove,
}: {
  action: PlanActionView
  editing: boolean
  late: boolean
  canMark: boolean
  busy: boolean
  onMark: (done: boolean) => void
  onChange: (patch: { title?: string; dueOn?: string }) => void
  onRemove?: () => void
}) {
  const meta = [
    developmentMessages.kind[action.kind],
    action.trackTitle,
    action.mentor ? interpolate(text.mentorWith, { name: action.mentor.name }) : null,
  ].filter(Boolean)
  return (
    <li className={action.doneAt ? 'dv-action done' : 'dv-action'}>
      {canMark ? (
        <Checkbox
          checked={action.doneAt !== null}
          disabled={busy}
          aria-label={interpolate(text.markDone, { title: action.title })}
          onChange={onMark}
        />
      ) : null}
      <div className="dv-action-body">
        {editing ? (
          <div className="dv-action-edit">
            <Input
              aria-label={text.actionTitle}
              value={action.title}
              maxLength={120}
              onChange={(event) => onChange({ title: event.target.value })}
            />
            <DatePicker
              label={text.dueLabel}
              hideLabel
              size="sm"
              value={action.dueOn}
              onChange={(dueOn) => (dueOn ? onChange({ dueOn }) : undefined)}
            />
            {onRemove ? (
              <Button variant="quiet" size="sm" aria-label={text.removeAction} onClick={onRemove}>
                <Trash aria-hidden="true" />
              </Button>
            ) : null}
          </div>
        ) : (
          <span className="dv-action-title">{action.title}</span>
        )}
        {action.detail && !editing ? <p className="dv-action-detail">{action.detail}</p> : null}
        <span className="dv-action-meta e-muted">
          {meta.join(' · ')}
          {editing ? null : (
            <>
              {' · '}
              <span className={late ? 'dv-late' : undefined}>
                {late ? `${text.late}, ` : ''}
                {interpolate(text.due, { date: formatCalendarDate(action.dueOn) })}
              </span>
            </>
          )}
        </span>
      </div>
    </li>
  )
}

export function PlanView({ plan, onChanged }: { plan: Plan; onChanged: (plan: Plan) => void }) {
  const today = localToday()
  const [content, setContent] = useState<PlanContent>(() => contentOf(plan))
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const run = async (action: () => Promise<Plan>) => {
    setBusy(true)
    setError(null)
    setSaved(false)
    try {
      const next = await action()
      onChanged(next)
      setContent(contentOf(next))
      return next
    } catch (caught) {
      setError(requestError(caught))
      return null
    } finally {
      setBusy(false)
    }
  }

  const change = (next: PlanContent) => {
    setContent(next)
    setDirty(true)
    setSaved(false)
  }

  const save = async () => {
    if (await run(() => savePlan(plan.id, content))) {
      setDirty(false)
      setSaved(true)
    }
  }

  const approve = async () => {
    if (dirty) {
      if (!(await run(() => savePlan(plan.id, content)))) return
      setDirty(false)
    }
    await run(() => approvePlan(plan.id))
  }

  if (plan.status === 'drafting') {
    return (
      <div className="dv-plan">
        <PlanPerson plan={plan} />
        <p className="dv-drafting">
          <AiTag>{text.draftedBy}</AiTag>
          {text.drafting}
        </p>
      </div>
    )
  }

  const editing = plan.canEdit
  const views = plan.content?.goals ?? []
  return (
    <div className="dv-plan-wrap">
      <div className="dv-plan">
        <PlanPerson plan={plan} />
        {plan.canApprove ? (
          <div className="dv-draft-note">
            <AiTag>{text.draftedBy}</AiTag>
            <p>{text.draftHint}</p>
            <Button variant="primary" size="sm" disabled={busy} onClick={approve}>
              {text.approve}
            </Button>
          </div>
        ) : null}
        <h3 className="e-visually-hidden">{text.goals}</h3>
        <ol className="dv-goals">
          {content.goals.map((goal, goalIndex) => {
            const view = views.find((candidate) => candidate.key === goal.key)
            const setGoal = (patch: Partial<PlanContent['goals'][number]>) =>
              change({
                goals: content.goals.map((candidate) =>
                  candidate.key === goal.key ? { ...candidate, ...patch } : candidate,
                ),
              })
            return (
              <li key={goal.key} className="dv-goal">
                <span className="dv-goal-number e-num">{goalIndex + 1}</span>
                <div className="dv-goal-body">
                  {editing ? (
                    <>
                      <Input
                        aria-label={interpolate(text.goalTitle, { number: goalIndex + 1 })}
                        className="dv-goal-input"
                        value={goal.title}
                        maxLength={100}
                        onChange={(event) => setGoal({ title: event.target.value })}
                      />
                      <Textarea
                        aria-label={text.why}
                        value={goal.why}
                        maxLength={400}
                        rows={2}
                        onChange={(event) => setGoal({ why: event.target.value })}
                      />
                    </>
                  ) : (
                    <>
                      <h4 className="dv-goal-title">{goal.title}</h4>
                      {goal.why ? <p className="dv-goal-why">{goal.why}</p> : null}
                    </>
                  )}
                  {view && view.evidence.length > 0 ? (
                    <p className="dv-evidence">
                      <span className="e-muted">{text.evidence}</span>
                      {view.evidence.map((item) => (
                        <span key={item.label} className="dv-evidence-chip">
                          {item.label}
                        </span>
                      ))}
                    </p>
                  ) : null}
                  <ul className="dv-actions" aria-label={text.actions}>
                    {goal.actions.map((action) => {
                      const shown = view?.actions.find((candidate) => candidate.key === action.key)
                      const merged: PlanActionView = {
                        ...action,
                        trackTitle: shown?.trackTitle ?? null,
                        mentor: shown?.mentor ?? null,
                      }
                      const setAction = (patch: { title?: string; dueOn?: string }) =>
                        setGoal({
                          actions: goal.actions.map((candidate) =>
                            candidate.key === action.key ? { ...candidate, ...patch } : candidate,
                          ),
                        })
                      return (
                        <ActionRow
                          key={action.key}
                          action={merged}
                          editing={editing}
                          late={!action.doneAt && action.dueOn < today}
                          canMark={plan.canMarkActions && !dirty}
                          busy={busy}
                          onMark={(done) => run(() => markAction(plan.id, action.key, done))}
                          onChange={setAction}
                          onRemove={
                            goal.actions.length > 1
                              ? () =>
                                  setGoal({
                                    actions: goal.actions.filter((candidate) => candidate.key !== action.key),
                                  })
                              : undefined
                          }
                        />
                      )
                    })}
                  </ul>
                </div>
              </li>
            )
          })}
        </ol>
        {error ? (
          <p className="e-field-error" role="alert">
            {error}
          </p>
        ) : null}
        {plan.canEdit ? (
          <div className="dv-buttons">
            <Button disabled={busy || !dirty} onClick={save}>
              {busy ? text.working : saved ? text.saved : text.save}
            </Button>
          </div>
        ) : null}
      </div>
      <aside className="dv-side">
        <PlanSide plan={plan} busy={busy} onClose={() => run(() => closePlan(plan.id))} />
      </aside>
    </div>
  )
}

function PlanPerson({ plan }: { plan: Plan }) {
  const person = plan.person
  if (!person) return null
  return (
    <div className="dv-person">
      <Avatar name={person.name} size="lg" />
      <div>
        <h2 className="e-h1 dv-person-name">{person.name}</h2>
        <p className="e-muted">
          {[person.positionTitle, person.teamName].filter(Boolean).join(' em ')}
          {' · '}
          {developmentMessages.status[plan.status]}
        </p>
      </div>
    </div>
  )
}

function PlanSide({ plan, busy, onClose }: { plan: Plan; busy: boolean; onClose: () => void }) {
  const lines = [
    plan.actionsTotal
      ? interpolate(text.progress, { done: plan.actionsDone, total: plan.actionsTotal })
      : null,
    plan.approvedBy && plan.approvedAt
      ? interpolate(text.approvedBy, { name: plan.approvedBy.name, date: shortMoment(plan.approvedAt) })
      : null,
    plan.lastCheckInAt ? interpolate(text.lastCheckIn, { date: shortMoment(plan.lastCheckInAt) }) : null,
    plan.nextCheckInOn ? interpolate(text.checkIn, { date: formatCalendarDate(plan.nextCheckInOn) }) : null,
  ].filter((line): line is string => line !== null)
  return (
    <>
      {plan.mentorSuggestion?.person ? (
        <section className="dv-mentor" aria-label={text.mentor}>
          <h3 className="dv-side-h">
            <AiTag>{text.mentor}</AiTag>
          </h3>
          <p className="dv-mentor-name">
            <Avatar name={plan.mentorSuggestion.person.name} size="sm" />
            {plan.mentorSuggestion.person.name}
          </p>
          <p className="e-muted">{plan.mentorSuggestion.reason}</p>
        </section>
      ) : null}
      {lines.length > 0 ? (
        <ul className="dv-trail">
          {lines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      ) : null}
      {plan.canClose ? (
        <div className="dv-close">
          <Button size="sm" disabled={busy} onClick={onClose}>
            {text.close}
          </Button>
          <p className="e-muted">{text.closeHint}</p>
        </div>
      ) : null}
    </>
  )
}
