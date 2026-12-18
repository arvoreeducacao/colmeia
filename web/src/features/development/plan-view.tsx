import { Trash } from '@phosphor-icons/react'
import { type ReactNode, useId, useState } from 'react'
import { addDays, type PlanContent } from '../../../../src/development/model.js'
import { useResource } from '../../api/use-resource.js'
import { formatCalendarDate, interpolate } from '../../i18n/format.js'
import { AiMark, AiTag } from '../../ui/ai.js'
import { AiBuilding, type AiBuildingSection, AiBuildingSections } from '../../ui/ai-building.js'
import { Avatar } from '../../ui/avatar.js'
import { Button } from '../../ui/button.js'
import { AllSaved } from '../../ui/all-saved.js'
import { Checkbox } from '../../ui/checkbox.js'
import { DatePicker } from '../../ui/date-picker.js'
import { Input, Textarea } from '../../ui/input.js'
import { Select } from '../../ui/select.js'
import { localToday } from '../people/format.js'
import { loadPeople } from '../people/load.js'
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

type AiState = 'fresh' | 'owned' | null

type Person = { id: string; name: string }

function AiField({
  state,
  caption,
  children,
}: {
  state: AiState
  caption?: string
  children: (wash?: string, describedBy?: string) => ReactNode
}) {
  if (state === null) return children()
  const fresh = state === 'fresh'
  return (
    <div className={fresh ? 'dv-ai-field e-ai-draft' : 'dv-ai-field e-ai-draft is-owned'}>
      {children('e-ai-wash', fresh ? caption : undefined)}
    </div>
  )
}

const planGoal = (key: string): AiBuildingSection => ({
  key,
  numbered: true,
  blocks: [
    { kind: 'field', height: 36 },
    { kind: 'text', lines: 2 },
    { kind: 'chips', count: 3 },
    { kind: 'row', count: 2 },
  ],
})

const planBlueprint: readonly AiBuildingSection[] = [planGoal('first'), planGoal('second'), planGoal('third')]

const planSideBlueprint: readonly AiBuildingSection[] = [
  {
    key: 'mentor',
    blocks: [
      { kind: 'heading', width: 50 },
      { kind: 'field', height: 64 },
    ],
  },
  {
    key: 'dates',
    blocks: [
      { kind: 'heading', width: 40 },
      { kind: 'text', lines: 3 },
    ],
  },
]

function DraftTag({ children }: { children: ReactNode }) {
  return (
    <AiTag>
      <span className="dv-ai-tag-mark">
        <AiMark />
        {children}
      </span>
    </AiTag>
  )
}

function ActionRow({
  action,
  aiTitle,
  aiCaption,
  editing,
  late,
  canMark,
  busy,
  onMark,
  onChange,
  onRemove,
}: {
  action: PlanActionView
  aiTitle: AiState
  aiCaption?: string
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
            <AiField state={aiTitle} caption={aiCaption}>
              {(wash, describedBy) => (
                <Input
                  aria-label={text.actionTitle}
                  aria-describedby={describedBy}
                  className={wash}
                  value={action.title}
                  maxLength={120}
                  onChange={(event) => onChange({ title: event.target.value })}
                />
              )}
            </AiField>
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

export function PlanView({
  plan,
  self = false,
  onChanged,
}: {
  plan: Plan
  self?: boolean
  onChanged: (plan: Plan) => void
}) {
  const today = localToday()
  const [content, setContent] = useState<PlanContent>(() => contentOf(plan))
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const captionId = useId()
  const [owned, setOwned] = useState<ReadonlySet<string>>(() => new Set())
  const [chosen, setChosen] = useState<Person | null>(null)
  const aiWritten = new Set(plan.aiWritten)
  const aiState = (field: string): AiState =>
    aiWritten.has(field) ? (owned.has(field) ? 'owned' : 'fresh') : null
  const own = (field: string) => {
    if (aiWritten.has(field) && !owned.has(field)) setOwned(new Set([...owned, field]))
  }

  const chooseMentor = (person: Person) => {
    setChosen(person)
    const mentoring = content.goals.some((goal) => goal.actions.some((action) => action.kind === 'mentoring'))
    const first = content.goals[0]
    change({
      goals: content.goals.map((goal) => {
        if (mentoring) {
          return {
            ...goal,
            actions: goal.actions.map((action) =>
              action.kind === 'mentoring' ? { ...action, mentorId: person.id } : action,
            ),
          }
        }
        if (goal.key !== first?.key || goal.actions.length >= 4) return goal
        const next =
          Math.max(0, ...goal.actions.map((action) => Number(action.key.split('_').at(-1)) || 0)) + 1
        return {
          ...goal,
          actions: [
            ...goal.actions,
            {
              key: `action_${goal.key.split('_').at(-1)}_${next}`,
              kind: 'mentoring' as const,
              title: interpolate(text.mentoringTitle, { name: person.name }),
              detail: '',
              dueOn: addDays(today, 60),
              trackId: null,
              mentorId: person.id,
              doneAt: null,
            },
          ],
        }
      }),
    })
  }

  const run = async (action: () => Promise<Plan>) => {
    setBusy(true)
    setError(null)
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
  }

  const save = async () => {
    if (await run(() => savePlan(plan.id, content))) {
      setDirty(false)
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
      <div className="dv-plan-wrap">
        <div className="dv-plan">
          <PlanPerson plan={plan} />
          <AiBuilding label={text.drafting} sections={planBlueprint} />
        </div>
        <aside className="dv-side" aria-hidden="true">
          <AiBuildingSections sections={planSideBlueprint} offset={2} />
        </aside>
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
            <DraftTag>{text.draftedBy}</DraftTag>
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
            const goalFields = [
              `${goal.key}.title`,
              `${goal.key}.why`,
              ...goal.actions.map((action) => `${action.key}.title`),
            ]
            const goalAi = editing && goalFields.some((field) => aiState(field) !== null)
            const goalFresh = goalFields.some((field) => aiState(field) === 'fresh')
            const caption = `${captionId}-${goal.key}`
            return (
              <li key={goal.key} className="dv-goal">
                <span className="dv-goal-number e-num">{goalIndex + 1}</span>
                <div className="dv-goal-body">
                  {goalAi ? (
                    <span
                      className={goalFresh ? 'dv-goal-ai' : 'dv-goal-ai is-owned'}
                      id={caption}
                      aria-hidden={goalFresh ? undefined : true}
                    >
                      <AiMark />
                      {text.aiWrote}
                    </span>
                  ) : null}
                  {editing ? (
                    <>
                      <AiField state={aiState(`${goal.key}.title`)} caption={caption}>
                        {(wash, describedBy) => (
                          <Input
                            aria-label={interpolate(text.goalTitle, { number: goalIndex + 1 })}
                            aria-describedby={describedBy}
                            className={wash ? `dv-goal-input ${wash}` : 'dv-goal-input'}
                            value={goal.title}
                            maxLength={100}
                            onChange={(event) => {
                              own(`${goal.key}.title`)
                              setGoal({ title: event.target.value })
                            }}
                          />
                        )}
                      </AiField>
                      <AiField state={aiState(`${goal.key}.why`)} caption={caption}>
                        {(wash, describedBy) => (
                          <Textarea
                            aria-label={text.why}
                            aria-describedby={describedBy}
                            className={wash}
                            value={goal.why}
                            maxLength={400}
                            rows={2}
                            onChange={(event) => {
                              own(`${goal.key}.why`)
                              setGoal({ why: event.target.value })
                            }}
                          />
                        )}
                      </AiField>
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
                        mentor:
                          chosen && action.mentorId === chosen.id
                            ? { ...chosen, preferredName: null }
                            : (shown?.mentor ?? null),
                      }
                      const setAction = (patch: { title?: string; dueOn?: string }) => {
                        if (patch.title !== undefined) own(`${action.key}.title`)
                        setGoal({
                          actions: goal.actions.map((candidate) =>
                            candidate.key === action.key ? { ...candidate, ...patch } : candidate,
                          ),
                        })
                      }
                      return (
                        <ActionRow
                          key={action.key}
                          action={merged}
                          aiTitle={aiState(`${action.key}.title`)}
                          aiCaption={caption}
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
            {dirty || busy ? (
              <Button disabled={busy} onClick={save}>
                {busy ? text.working : text.save}
              </Button>
            ) : (
              <AllSaved />
            )}
          </div>
        ) : null}
      </div>
      <aside className="dv-side">
        <PlanSide
          plan={plan}
          self={self}
          busy={busy}
          chosen={chosen}
          onChoose={plan.canEdit ? chooseMentor : undefined}
          onClose={() => run(() => closePlan(plan.id))}
        />
      </aside>
    </div>
  )
}

function PlanPerson({ plan }: { plan: Plan }) {
  const person = plan.person
  if (!person) return null
  return (
    <div className="dv-person">
      <Avatar name={person.name} personId={person.id} size="lg" />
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

function MentorPicker({
  plan,
  onPick,
  onCancel,
}: {
  plan: Plan
  onPick: (person: Person) => void
  onCancel: () => void
}) {
  const people = useResource(loadPeople)
  const excluded = new Set([plan.person?.id, plan.leader?.id, plan.mentorSuggestion?.person?.id])
  const rows =
    people.status === 'ready'
      ? people.data.rows.filter((row) => row.group === 'active' && !excluded.has(row.id))
      : []
  return (
    <div className="dv-mentor-pick">
      <Select
        label={text.mentorPicker}
        hideLabel
        size="sm"
        searchable
        placeholder={text.mentorPickerPlaceholder}
        disabled={people.status !== 'ready'}
        options={rows.map((row) => ({ value: row.id, label: row.name }))}
        onChange={(id) => {
          const row = rows.find((candidate) => candidate.id === id)
          if (row) onPick({ id: row.id, name: row.name })
        }}
      />
      <Button variant="quiet" size="sm" onClick={onCancel}>
        {text.cancelPick}
      </Button>
    </div>
  )
}

function MentorCard({
  plan,
  chosen,
  onChoose,
}: {
  plan: Plan
  chosen: Person | null
  onChoose?: (person: Person) => void
}) {
  const [picking, setPicking] = useState(false)
  const suggestion = plan.mentorSuggestion
  const shown = chosen ?? suggestion?.person ?? null
  if (!shown) return null
  return (
    <section className="dv-mentor" aria-label={chosen ? text.mentorChosen : text.mentor}>
      <h3 className="dv-side-h">
        {chosen ? <span className="e-chip">{text.mentorChosen}</span> : <DraftTag>{text.mentor}</DraftTag>}
      </h3>
      <p className="dv-mentor-name">
        <Avatar name={shown.name} personId={shown.id} size="sm" />
        {shown.name}
      </p>
      {!chosen && suggestion ? <p className="dv-mentor-reason">{suggestion.reason}</p> : null}
      {onChoose ? (
        picking ? (
          <MentorPicker
            plan={plan}
            onCancel={() => setPicking(false)}
            onPick={(person) => {
              setPicking(false)
              onChoose(person)
            }}
          />
        ) : (
          <Button size="sm" onClick={() => setPicking(true)}>
            {text.chooseMentor}
          </Button>
        )
      ) : null}
    </section>
  )
}

function PlanSide({
  plan,
  self,
  busy,
  chosen,
  onChoose,
  onClose,
}: {
  plan: Plan
  self: boolean
  busy: boolean
  chosen: Person | null
  onChoose?: (person: Person) => void
  onClose: () => void
}) {
  const lines = [
    plan.actionsTotal
      ? interpolate(text.progress, { done: plan.actionsDone, total: plan.actionsTotal })
      : null,
    plan.approvedBy && plan.approvedAt
      ? interpolate(text.approvedBy, { name: plan.approvedBy.name, date: shortMoment(plan.approvedAt) })
      : null,
    plan.lastCheckInAt ? interpolate(text.lastCheckIn, { date: shortMoment(plan.lastCheckInAt) }) : null,
    plan.nextCheckInOn
      ? interpolate(self ? text.checkInSelf : text.checkIn, { date: formatCalendarDate(plan.nextCheckInOn) })
      : null,
  ].filter((line): line is string => line !== null)
  return (
    <>
      <MentorCard plan={plan} chosen={chosen} onChoose={onChoose} />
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
