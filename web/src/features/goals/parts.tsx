import { type ReactNode, useEffect, useId, useRef, useState } from 'react'
import { interpolate, plural } from '../../i18n/format.js'
import { AiMark } from '../../ui/ai.js'
import { useAutoGrow } from '../../ui/auto-grow.js'
import { Button } from '../../ui/button.js'
import { Checkbox } from '../../ui/checkbox.js'
import { ChoiceGroup } from '../../ui/choice-group.js'
import { Input, Textarea } from '../../ui/input.js'
import { Select } from '../../ui/select.js'
import { StatusDot } from '../../ui/status-dot.js'
import {
  type AlertMove,
  approveGoal,
  createPersonGoal,
  decideAlert,
  type Goal,
  type GoalAlert,
  type GoalDetail,
  type GoalText,
  GoalsRequestError,
  type GoalsOverview,
  saveGoal,
  updateGoal,
} from './api.js'
import { goalsMessages as t } from './messages.js'
import { percent, riskDot, type TeamGroup } from './view.js'

export const LEAVE_MS = 300
export const UNDO_MS = 5000

export function requestError(error: unknown): string {
  if (error instanceof GoalsRequestError && error.code && error.code in t.goal.failure)
    return t.goal.failure[error.code as keyof typeof t.goal.failure]
  return t.goal.failure.generic
}

const timeFormat = new Intl.DateTimeFormat('pt-BR', {
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'America/Sao_Paulo',
})

const nameOf = (person: { name: string; preferredName: string | null } | null) =>
  person ? (person.preferredName ?? person.name) : ''

export function Labeled({ label, children }: { label: string; children: (id: string) => ReactNode }) {
  const id = useId()
  return (
    <div className="gl-draft-label">
      <label htmlFor={id}>{label}</label>
      {children(id)}
    </div>
  )
}

export function ProgressBar({ value, label }: { value: number; label: string }) {
  return (
    <span className="gl-progress">
      <span
        className="gl-progress-track"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={value}
      >
        <span className="gl-progress-fill" style={{ width: `${Math.min(100, Math.max(0, value))}%` }} />
      </span>
      <span className="gl-progress-value e-num">{percent(value)}</span>
    </span>
  )
}

type Phase = 'shown' | 'leaving' | 'undo' | 'gone'
type Row = { alert: GoalAlert; phase: Phase; fresh: boolean }

export function sentLine(alert: GoalAlert): string {
  const time = alert.decidedAt ? timeFormat.format(new Date(alert.decidedAt)) : ''
  return interpolate(alert.sent ? t.alerts.sent : t.alerts.notSent, { leader: nameOf(alert.leader), time })
}

function MessageEditor({
  alert,
  value,
  edited,
  onChange,
}: {
  alert: GoalAlert
  value: string
  edited: boolean
  onChange: (value: string) => void
}) {
  const ref = useAutoGrow(value)
  return (
    <textarea
      ref={ref}
      className={edited ? 'gl-message' : 'gl-message is-ai'}
      aria-label={interpolate(t.alerts.messageLabel, { leader: nameOf(alert.leader) })}
      value={value}
      rows={2}
      onChange={(event) => onChange(event.target.value)}
    />
  )
}

function ProposedAlert({
  alert,
  primary,
  busy,
  error,
  onApprove,
  onDismiss,
}: {
  alert: GoalAlert
  primary: boolean
  busy: boolean
  error: boolean
  onApprove: (message: string | undefined) => void
  onDismiss: () => void
}) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState(alert.message)
  const edited = text !== alert.message
  return (
    <>
      <StatusDot status={riskDot(alert.reason)} />
      <div className="gl-alert-body">
        <b>
          {alert.title}
          {alert.team ? <span className="gl-alert-team"> · {alert.team.name}</span> : null}
        </b>
        <p>{alert.why}</p>
        <p className="gl-alert-nudge">
          <AiMark />
          {interpolate(t.alerts.nudge, { leader: nameOf(alert.leader) })}
        </p>
        <button type="button" className="gl-text-link" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? t.alerts.hideMessage : t.alerts.showMessage}
        </button>
        {open ? <MessageEditor alert={alert} value={text} edited={edited} onChange={setText} /> : null}
        {error ? (
          <p className="e-field-error" role="alert">
            {t.alerts.failure}
          </p>
        ) : null}
      </div>
      <div className="gl-alert-actions">
        <Button
          variant={primary ? 'primary' : 'default'}
          size="sm"
          disabled={busy || text.trim() === ''}
          onClick={() => onApprove(edited ? text : undefined)}
        >
          {busy ? t.alerts.working : t.alerts.approve}
        </Button>
        <Button variant="quiet" size="sm" disabled={busy} onClick={onDismiss}>
          {t.alerts.dismiss}
        </Button>
      </div>
    </>
  )
}

export function AlertList({ alerts }: { alerts: readonly GoalAlert[] }) {
  const [rows, setRows] = useState<Row[]>(() =>
    alerts
      .filter((alert) => alert.status !== 'dismissed')
      .map((alert) => ({ alert, phase: 'shown', fresh: false })),
  )
  const [busy, setBusy] = useState<string | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const timers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map())
  useEffect(() => {
    const pending = timers.current
    return () => {
      for (const timer of pending.values()) clearTimeout(timer)
    }
  }, [])
  const patch = (id: string, change: Partial<Row>) =>
    setRows((current) => current.map((row) => (row.alert.id === id ? { ...row, ...change } : row)))
  const later = (id: string, ms: number, run: () => void) => {
    const previous = timers.current.get(id)
    if (previous) clearTimeout(previous)
    timers.current.set(id, setTimeout(run, ms))
  }
  const fromOverview = (overview: GoalsOverview, id: string, fallback: GoalAlert) =>
    overview.alerts.find((alert) => alert.id === id) ?? fallback
  const move = async (row: Row, kind: AlertMove, message?: string) => {
    const id = row.alert.id
    setBusy(id)
    setFailed(null)
    try {
      const alert = fromOverview(await decideAlert(id, kind, message), id, row.alert)
      if (kind === 'approve') patch(id, { alert, fresh: true })
      else if (kind === 'dismiss') {
        patch(id, { alert, phase: 'leaving' })
        later(id, LEAVE_MS, () => {
          patch(id, { phase: 'undo' })
          later(id, UNDO_MS, () => patch(id, { phase: 'gone' }))
        })
      } else {
        const timer = timers.current.get(id)
        if (timer) clearTimeout(timer)
        patch(id, { alert, phase: 'shown' })
      }
    } catch {
      setFailed(id)
    } finally {
      setBusy(null)
    }
  }
  const proposed = rows.filter((row) => row.phase === 'shown' && row.alert.status === 'proposed')
  const primary = proposed[0]?.alert.id ?? null
  if (rows.length === 0) return <p className="gl-alert-empty">{t.alerts.empty}</p>
  return (
    <>
      <p className="gl-alert-count" aria-live="polite">
        {plural(proposed.length, t.alerts.pending)}
      </p>
      <ul className="gl-alerts">
        {rows.map((row) => {
          if (row.phase === 'gone') return null
          if (row.phase === 'undo')
            return (
              <li key={row.alert.id} className="gl-alert is-quiet">
                <p className="gl-alert-line" role="status">
                  {t.alerts.dismissedLine}
                  <button
                    type="button"
                    className="gl-text-link"
                    disabled={busy === row.alert.id}
                    onClick={() => void move(row, 'undo')}
                  >
                    {t.alerts.undo}
                  </button>
                </p>
              </li>
            )
          if (row.alert.status === 'approved')
            return (
              <li key={row.alert.id} className={`gl-alert is-quiet${row.fresh ? ' e-fresh' : ''}`}>
                <p className="gl-alert-line" role="status">
                  {sentLine(row.alert)}
                </p>
              </li>
            )
          return (
            <li
              key={row.alert.id}
              className={row.phase === 'leaving' ? 'gl-alert is-leaving' : 'gl-alert'}
              aria-hidden={row.phase === 'leaving' ? true : undefined}
            >
              <ProposedAlert
                alert={row.alert}
                primary={row.alert.id === primary}
                busy={busy === row.alert.id}
                error={failed === row.alert.id}
                onApprove={(message) => void move(row, 'approve', message)}
                onDismiss={() => void move(row, 'dismiss')}
              />
            </li>
          )
        })}
      </ul>
    </>
  )
}

type Field = keyof GoalText

function ApprovalGoal({
  goal,
  index,
  value,
  owned,
  onChange,
}: {
  goal: Goal
  index: number
  value: GoalText
  owned: ReadonlySet<Field>
  onChange: (field: Field, value: string) => void
}) {
  const ai = new Set(goal.aiWritten)
  const fresh = (field: Field) => ai.has(field) && !owned.has(field)
  const wash = (field: Field) => (fresh(field) ? 'e-ai-wash' : undefined)
  const anyFresh = (['title', 'measure', 'why'] as const).some(fresh)
  const caption = `gl-ai-${goal.id}`
  return (
    <li className="gl-draft-goal">
      <span className="gl-draft-number e-num">{index + 1}</span>
      <div className="gl-draft-fields">
        {goal.aiWritten.length > 0 ? (
          <span className={anyFresh ? 'gl-ai-caption' : 'gl-ai-caption is-owned'} id={caption}>
            <AiMark />
            {t.goal.aiWrote}
          </span>
        ) : null}
        <Input
          aria-label={`${t.goal.title} ${index + 1}`}
          aria-describedby={fresh('title') ? caption : undefined}
          className={wash('title')}
          value={value.title}
          maxLength={120}
          onChange={(event) => onChange('title', event.target.value)}
        />
        <Labeled label={t.goal.measure}>
          {(id) => (
            <Input
              id={id}
              size="sm"
              aria-describedby={fresh('measure') ? caption : undefined}
              className={wash('measure')}
              value={value.measure}
              maxLength={160}
              onChange={(event) => onChange('measure', event.target.value)}
            />
          )}
        </Labeled>
        <Labeled label={t.goal.why}>
          {(id) => (
            <Textarea
              id={id}
              aria-describedby={fresh('why') ? caption : undefined}
              className={wash('why')}
              value={value.why}
              maxLength={400}
              rows={2}
              onChange={(event) => onChange('why', event.target.value)}
            />
          )}
        </Labeled>
        {goal.evidence.length > 0 ? (
          <p className="gl-evidence">
            <span className="e-muted">{t.goal.evidence}</span>
            {goal.evidence.map((item) => (
              <span key={item.label} className="gl-evidence-chip">
                {item.label}
              </span>
            ))}
          </p>
        ) : null}
      </div>
    </li>
  )
}

export function TeamApproval({
  group,
  primary,
  onApproved,
}: {
  group: TeamGroup
  primary: boolean
  onApproved: (goals: GoalDetail[]) => void
}) {
  const [values, setValues] = useState<Record<string, GoalText>>(() =>
    Object.fromEntries(
      group.goals.map((goal) => [goal.id, { title: goal.title, measure: goal.measure, why: goal.why }]),
    ),
  )
  const [owned, setOwned] = useState<Record<string, ReadonlySet<Field>>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const approvable = group.goals.filter((goal) => goal.canApprove)
  const ready = approvable.every((goal) => (values[goal.id]?.title ?? '').trim() !== '')
  const approve = async () => {
    setBusy(true)
    setError(null)
    try {
      const done: GoalDetail[] = []
      for (const goal of approvable) {
        const value = values[goal.id]
        const changed =
          value && (value.title !== goal.title || value.measure !== goal.measure || value.why !== goal.why)
        if (value && changed) await saveGoal(goal.id, value)
        done.push(await approveGoal(goal.id))
      }
      onApproved(done)
    } catch (caught) {
      setError(requestError(caught))
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="gl-draft" aria-label={group.name}>
      <div className="gl-draft-head">
        <AiMark />
        <p>{interpolate(t.goal.draftHint, { team: group.name })}</p>
        <Button
          variant={primary ? 'primary' : 'default'}
          size="sm"
          disabled={busy || !ready}
          onClick={approve}
        >
          {approvable.length === 1 ? t.goal.approveOne : t.goal.approve}
        </Button>
      </div>
      <ol className="gl-draft-goals">
        {approvable.map((goal, index) => (
          <ApprovalGoal
            key={goal.id}
            goal={goal}
            index={index}
            value={values[goal.id] ?? { title: '', measure: '', why: '' }}
            owned={owned[goal.id] ?? new Set()}
            onChange={(field, value) => {
              setValues({ ...values, [goal.id]: { ...(values[goal.id] as GoalText), [field]: value } })
              setOwned({ ...owned, [goal.id]: new Set([...(owned[goal.id] ?? []), field]) })
            }}
          />
        ))}
      </ol>
      {error ? (
        <p className="e-field-error" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  )
}

const confidenceChoices = (['on_track', 'at_risk'] as const).map((id) => ({
  id,
  label: t.confidence[id],
}))

export function UpdateForm({
  goal,
  primary,
  onSaved,
}: {
  goal: Goal
  primary: boolean
  onSaved: (goal: GoalDetail) => void
}) {
  const [progress, setProgress] = useState(String(goal.progress))
  const [confidence, setConfidence] = useState<'on_track' | 'at_risk'>(
    goal.confidence === null || goal.confidence === 'on_track' ? 'on_track' : 'at_risk',
  )
  const [comment, setComment] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const number = Number(progress)
  const valid = progress.trim() !== '' && Number.isInteger(number) && number >= 0 && number <= 100
  const submit = async () => {
    setBusy(true)
    setError(null)
    try {
      onSaved(await updateGoal(goal.id, { progress: number, confidence, comment: comment.trim() }))
      setComment('')
    } catch (caught) {
      setError(requestError(caught))
    } finally {
      setBusy(false)
    }
  }
  return (
    <form
      className="gl-update"
      onSubmit={(event) => {
        event.preventDefault()
        if (valid && !busy) void submit()
      }}
    >
      <div className="gl-update-progress">
        <label htmlFor={`gl-progress-${goal.id}`}>{t.update.progress}</label>
        <span className="gl-update-percent">
          <Input
            id={`gl-progress-${goal.id}`}
            size="sm"
            inputMode="numeric"
            value={progress}
            maxLength={3}
            aria-invalid={!valid || undefined}
            onChange={(event) => setProgress(event.target.value.replace(/\D/g, ''))}
          />
          <span aria-hidden="true">%</span>
        </span>
      </div>
      <div className="gl-update-confidence">
        <span aria-hidden="true">{t.update.confidence}</span>
        <ChoiceGroup
          label={t.update.confidence}
          choices={confidenceChoices}
          value={confidence}
          onChange={setConfidence}
        />
      </div>
      <Textarea
        className="gl-update-comment"
        aria-label={t.update.comment}
        placeholder={t.update.commentPlaceholder}
        value={comment}
        maxLength={500}
        rows={1}
        onChange={(event) => setComment(event.target.value)}
      />
      <Button type="submit" variant={primary ? 'primary' : 'default'} size="sm" disabled={busy || !valid}>
        {busy ? t.update.sending : t.update.send}
      </Button>
      {error ? (
        <p className="e-field-error" role="alert">
          {error}
        </p>
      ) : null}
    </form>
  )
}

export function NewGoalForm({
  reports,
  onCreated,
  onCancel,
}: {
  reports: GoalsOverview['reports']
  onCreated: (goal: GoalDetail) => void
  onCancel: () => void
}) {
  const [personId, setPersonId] = useState<string | null>(
    reports.length === 1 ? (reports[0]?.id ?? null) : null,
  )
  const [text, setText] = useState<GoalText>({ title: '', measure: '', why: '' })
  const [linkPlan, setLinkPlan] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const ready = personId !== null && text.title.trim() !== ''
  const submit = async () => {
    if (!personId) return
    setBusy(true)
    setError(null)
    try {
      onCreated(await createPersonGoal({ ...text, personId, linkPlan }))
    } catch (caught) {
      setError(requestError(caught))
    } finally {
      setBusy(false)
    }
  }
  return (
    <form
      className="gl-new"
      aria-label={t.newGoal.title}
      onSubmit={(event) => {
        event.preventDefault()
        if (ready && !busy) void submit()
      }}
    >
      <Select
        label={t.newGoal.person}
        size="sm"
        placeholder={t.newGoal.personPlaceholder}
        value={personId}
        options={reports.map((person) => ({ value: person.id, label: person.name }))}
        onChange={setPersonId}
      />
      <Labeled label={t.newGoal.goalTitle}>
        {(id) => (
          <Input
            id={id}
            size="sm"
            value={text.title}
            maxLength={120}
            onChange={(event) => setText({ ...text, title: event.target.value })}
          />
        )}
      </Labeled>
      <Labeled label={t.newGoal.measure}>
        {(id) => (
          <Input
            id={id}
            size="sm"
            value={text.measure}
            maxLength={160}
            onChange={(event) => setText({ ...text, measure: event.target.value })}
          />
        )}
      </Labeled>
      <Labeled label={t.newGoal.why}>
        {(id) => (
          <Textarea
            id={id}
            value={text.why}
            maxLength={400}
            rows={2}
            onChange={(event) => setText({ ...text, why: event.target.value })}
          />
        )}
      </Labeled>
      <Checkbox checked={linkPlan} onChange={setLinkPlan}>
        {t.newGoal.linkPlan}
      </Checkbox>
      <p className="gl-new-hint e-muted">{t.newGoal.hint}</p>
      <div className="gl-new-actions">
        <Button type="submit" variant="primary" size="sm" disabled={busy || !ready}>
          {t.newGoal.create}
        </Button>
        <Button variant="quiet" size="sm" disabled={busy} onClick={onCancel}>
          {t.newGoal.cancel}
        </Button>
      </div>
      {error ? (
        <p className="e-field-error" role="alert">
          {error}
        </p>
      ) : null}
    </form>
  )
}
