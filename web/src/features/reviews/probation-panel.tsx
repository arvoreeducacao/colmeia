import { useId, useState } from 'react'
import type { Resource } from '../../api/use-resource.js'
import { formatCalendarDate, interpolate, plural } from '../../i18n/format.js'
import { AiMark } from '../../ui/ai.js'
import { useAutoGrow } from '../../ui/auto-grow.js'
import { Button } from '../../ui/button.js'
import { FilterTabs } from '../../ui/filter-tabs.js'
import { HelpTip } from '../../ui/help-tip.js'
import { ResourceView } from '../../ui/resource-view.js'
import { type Status, StatusDot } from '../../ui/status-dot.js'
import {
  type Checkpoint,
  cancelProbation,
  type Decision,
  decideCheckpoint,
  type Hiring,
  isForbidden,
  type ProbationDetail,
  ProbationRequestError,
  type ProbationSummary,
} from './probation-api.js'
import { probationMessages } from './probation-messages.js'

const text = probationMessages.panel
const decisionText = probationMessages.decision
const cancelText = probationMessages.cancel

const signalDot: Record<'ok' | 'watch' | 'risk', Status> = { ok: 'ok', watch: 'warn', risk: 'risk' }

export function situationOf(period: ProbationSummary): { status: Status; label: string } {
  const s = probationMessages.situation
  if (period.status !== 'open') {
    return { status: period.status === 'confirmed' ? 'ok' : 'idle', label: s[period.status] }
  }
  if (period.overdue) return { status: 'risk', label: s.overdue }
  if (period.risk) return { status: 'risk', label: s.risk }
  if (period.waitingDecision) return { status: 'warn', label: s.waiting }
  if (period.current?.held && period.current.status === 'asking') return { status: 'warn', label: s.held }
  if (period.current?.status === 'asking') return { status: 'info', label: s.asking }
  return { status: 'ok', label: s.scheduled }
}

export function defaultCheckpoint(detail: ProbationDetail): number | null {
  const open = detail.checkpoints.find((checkpoint) => checkpoint.day === detail.current?.day)
  const read = [...detail.checkpoints].reverse().find((checkpoint) => checkpoint.reading)
  return (open ?? read ?? detail.checkpoints[0])?.day ?? null
}

export const awaitsDecision = (detail: ProbationDetail, checkpoint: Checkpoint) =>
  detail.canDecide && (checkpoint.status === 'asking' || checkpoint.status === 'ready')

const isLast = (detail: ProbationDetail, checkpoint: Checkpoint) =>
  detail.checkpoints
    .filter((candidate) => candidate.id !== checkpoint.id)
    .every((candidate) => !['scheduled', 'asking', 'ready'].includes(candidate.status))

const shortMoment = (value: string) => formatCalendarDate(value.slice(0, 10))

function ReadingTable({ checkpoint }: { checkpoint: Checkpoint }) {
  const reading = checkpoint.reading
  if (!reading) return null
  return (
    <table className="pb-cmp">
      <caption className="e-visually-hidden">
        {interpolate(text.checkpointTab, { day: checkpoint.day })}
      </caption>
      <thead>
        <tr>
          <th scope="col">
            <span className="e-visually-hidden">{text.columns.topic}</span>
          </th>
          <th scope="col">{text.columns.atHiring}</th>
          <th scope="col">{text.columns.today}</th>
        </tr>
      </thead>
      <tbody>
        {reading.rows.map((row) => (
          <tr key={row.topic}>
            <th scope="row">{row.topic}</th>
            <td data-label={text.columns.atHiring}>
              {row.atHiring ?? <span className="e-muted">{text.noHiringNote}</span>}
            </td>
            <td data-label={text.columns.today}>
              <span className="pb-today">
                <StatusDot status={signalDot[row.signal]} label={text.signal[row.signal]} />
                <span>{row.today}</span>
              </span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function ReadingNotes({ checkpoint }: { checkpoint: Checkpoint }) {
  const reading = checkpoint.reading
  if (!reading) {
    const waiting = checkpoint.status === 'asking'
    return <p className="pp-note">{waiting ? text.noReadingYet : text.noReading}</p>
  }
  return (
    <dl className="pb-notes">
      <div className="pb-ai">
        <dt>
          <AiMark />
          {text.summary}
        </dt>
        <dd>{reading.summary}</dd>
      </div>
      {reading.risk && reading.riskReason ? (
        <div className="pb-ai">
          <dt>
            <AiMark />
            {text.riskReason}
          </dt>
          <dd>{reading.riskReason}</dd>
        </div>
      ) : null}
    </dl>
  )
}

function Answers({ checkpoint }: { checkpoint: Checkpoint }) {
  if (checkpoint.checkins.length === 0) return null
  return (
    <section className="pb-block" aria-label={text.answers}>
      <h4 className="pb-h">{text.answers}</h4>
      <ul className="pb-answers">
        {checkpoint.checkins.map((checkin) => (
          <li key={checkin.respondent}>
            <span className="pb-who">
              <b>{checkin.person?.name ?? text.respondent[checkin.respondent]}</b>
              <span className="e-muted">{text.respondent[checkin.respondent]}</span>
              {checkin.answeredAt ? (
                <time className="e-num e-muted" dateTime={checkin.answeredAt}>
                  {shortMoment(checkin.answeredAt)}
                </time>
              ) : null}
            </span>
            {checkin.answer ? (
              <q className="pb-answer">{checkin.answer}</q>
            ) : (
              <span className="e-muted">
                {checkin.askedAt ? text.waitingAnswer : checkpoint.held ? text.notApproved : text.notAsked}
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}

function HiringEvidence({ hiring }: { hiring: Hiring | null }) {
  return (
    <section className="pb-block" aria-label={text.hiring}>
      <h4 className="pb-h">{text.hiring}</h4>
      {hiring ? (
        <ul className="pb-hiring">
          <li className="e-muted">{interpolate(text.hiringFor, { opening: hiring.openingTitle })}</li>
          {hiring.screening ? (
            <li>
              <b>{text.screening}</b>
              <span className="e-num">
                {interpolate(text.score, { score: hiring.screening.score.toLocaleString('pt-BR') })}
              </span>
              <span>{hiring.screening.summary}</span>
            </li>
          ) : null}
          {hiring.trials.map((trial) => (
            <li key={`${trial.kind}-${trial.stage}`}>
              <b>{trial.stage || text.trial[trial.kind]}</b>
              {trial.score === null ? null : (
                <span className="e-num">
                  {interpolate(text.score, { score: trial.score.toLocaleString('pt-BR') })}
                </span>
              )}
              <span>{trial.summary}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="pp-note">{text.noHiring}</p>
      )}
    </section>
  )
}

function Activity({ activity }: { activity: ProbationDetail['activity'] }) {
  const parts = [
    plural(activity.oneOnOnes, text.oneOnOnes),
    activity.lastOneOnOneAt
      ? interpolate(text.lastOneOnOne, { date: shortMoment(activity.lastOneOnOneAt) })
      : null,
    plural(activity.feedbacksReceived, text.feedbacks),
  ].filter(Boolean)
  return (
    <p className="pb-activity">
      <span className="pb-activity-label">{text.activity}</span>
      <HelpTip label={text.activity} text={text.activityHelp} />
      <span>{parts.join(' · ')}</span>
    </p>
  )
}

function decisionError(error: unknown): string {
  if (error instanceof ProbationRequestError) {
    if (error.code === 'invalid_state') return decisionText.failure.invalid_state
    if (error.code === 'forbidden') return decisionText.failure.forbidden
  }
  return decisionText.failure.generic
}

function NoteField({
  label,
  hint,
  value,
  onChange,
  required,
}: {
  label: string
  hint: string
  value: string
  onChange: (value: string) => void
  required?: boolean
}) {
  const id = useId()
  const grow = useAutoGrow(value)
  return (
    <div className="e-field">
      <label className="e-label" htmlFor={id}>
        {label}
      </label>
      <textarea
        ref={grow}
        id={id}
        className="pb-textarea"
        rows={3}
        maxLength={required ? 500 : 2000}
        required={required}
        aria-describedby={`${id}-hint`}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      <span className="e-field-hint" id={`${id}-hint`}>
        {hint}
      </span>
    </div>
  )
}

function DecisionBox({
  detail,
  checkpoint,
  onSaved,
}: {
  detail: ProbationDetail
  checkpoint: Checkpoint
  onSaved: (detail: ProbationDetail) => void
}) {
  const [note, setNote] = useState('')
  const [ending, setEnding] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const name = detail.person?.preferredName ?? detail.person?.name ?? ''
  const late = checkpoint.dueOn < new Date().toISOString().slice(0, 10)
  const decide = async (decision: Decision) => {
    setSaving(true)
    setError(null)
    try {
      const trimmed = note.trim()
      onSaved(await decideCheckpoint(detail.id, checkpoint.day, { decision, note: trimmed || undefined }))
    } catch (caught) {
      setError(decisionError(caught))
    } finally {
      setSaving(false)
    }
  }
  const suggestion = checkpoint.reading?.suggestion
  return (
    <section className="pb-decide" aria-label={interpolate(decisionText.title, { day: checkpoint.day })}>
      <div className="pb-decide-head">
        <b>{interpolate(decisionText.title, { day: checkpoint.day })}</b>
        <span className={late ? 'pb-late' : 'e-muted'}>
          {interpolate(late ? decisionText.overdue : decisionText.due, {
            date: formatCalendarDate(checkpoint.dueOn),
          })}
        </span>
      </div>
      {suggestion ? (
        <p className="pb-suggestion">
          <AiMark />
          <span>
            <span className="e-visually-hidden">{text.suggestion}: </span>
            {suggestion}
          </span>
        </p>
      ) : null}
      {ending ? (
        <div className="pb-confirm">
          <b>{interpolate(decisionText.endTitle, { name })}</b>
          <p className="pp-note">{decisionText.endText}</p>
        </div>
      ) : null}
      <NoteField label={decisionText.note} hint={decisionText.noteHint} value={note} onChange={setNote} />
      {error ? (
        <p className="e-field-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="pb-actions">
        {ending ? (
          <>
            <Button variant="primary" disabled={saving} onClick={() => decide('end')}>
              {saving ? decisionText.saving : decisionText.endConfirm}
            </Button>
            <Button disabled={saving} onClick={() => setEnding(false)}>
              {decisionText.back}
            </Button>
          </>
        ) : (
          <>
            <Button variant="primary" disabled={saving} onClick={() => decide('continue')}>
              {saving
                ? decisionText.saving
                : isLast(detail, checkpoint)
                  ? decisionText.confirm
                  : decisionText.continue}
            </Button>
            <Button disabled={saving} onClick={() => setEnding(true)}>
              {decisionText.end}
            </Button>
          </>
        )}
      </div>
    </section>
  )
}

function Decided({ checkpoint }: { checkpoint: Checkpoint }) {
  if (!checkpoint.decision) return null
  return (
    <section className="pb-decided" aria-label={interpolate(decisionText.title, { day: checkpoint.day })}>
      <span className="pb-today">
        <StatusDot status={checkpoint.decision === 'continue' ? 'ok' : 'idle'} />
        <b>{decisionText.decided[checkpoint.decision]}</b>
        {checkpoint.decidedBy && checkpoint.decidedAt ? (
          <span className="e-muted">
            {interpolate(decisionText.decidedBy, {
              name: checkpoint.decidedBy.name,
              date: shortMoment(checkpoint.decidedAt),
            })}
          </span>
        ) : null}
      </span>
      {checkpoint.decisionNote ? <p className="pb-answer">{checkpoint.decisionNote}</p> : null}
    </section>
  )
}

function CheckpointView({
  detail,
  checkpoint,
  onSaved,
}: {
  detail: ProbationDetail
  checkpoint: Checkpoint
  onSaved: (detail: ProbationDetail) => void
}) {
  if (checkpoint.status === 'scheduled') {
    return (
      <p className="pp-note pb-pad">
        {interpolate(checkpoint.held ? text.held : text.scheduled, {
          date: formatCalendarDate(checkpoint.askOn),
          due: formatCalendarDate(checkpoint.dueOn),
        })}
      </p>
    )
  }
  return (
    <>
      <ReadingTable checkpoint={checkpoint} />
      <div className="pb-pad pb-stack">
        <ReadingNotes checkpoint={checkpoint} />
        {checkpoint.status === 'missed' ? <p className="pp-note">{text.missed}</p> : null}
        {checkpoint.status === 'closed' ? <p className="pp-note">{text.closed}</p> : null}
        <Answers checkpoint={checkpoint} />
        <Decided checkpoint={checkpoint} />
      </div>
      {awaitsDecision(detail, checkpoint) ? (
        <DecisionBox detail={detail} checkpoint={checkpoint} onSaved={onSaved} />
      ) : null}
    </>
  )
}

function CancelBox({
  detail,
  onSaved,
}: {
  detail: ProbationDetail
  onSaved: (detail: ProbationDetail) => void
}) {
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(false)
  if (!detail.canCancel) return null
  if (!open) {
    return (
      <div className="pb-cancel-row">
        <Button variant="quiet" size="sm" onClick={() => setOpen(true)}>
          {cancelText.open}
        </Button>
      </div>
    )
  }
  const submit = async () => {
    setSaving(true)
    setError(false)
    try {
      onSaved(await cancelProbation(detail.id, reason.trim()))
    } catch {
      setError(true)
    } finally {
      setSaving(false)
    }
  }
  return (
    <section className="pb-cancel" aria-label={cancelText.title}>
      <b>{cancelText.title}</b>
      <p className="pp-note">{cancelText.text}</p>
      <NoteField
        label={cancelText.reason}
        hint={cancelText.reasonHint}
        value={reason}
        onChange={setReason}
        required
      />
      {error ? (
        <p className="e-field-error" role="alert">
          {cancelText.failure}
        </p>
      ) : null}
      <div className="pb-actions">
        <Button disabled={saving || reason.trim() === ''} onClick={submit}>
          {saving ? decisionText.saving : cancelText.confirm}
        </Button>
        <Button variant="quiet" disabled={saving} onClick={() => setOpen(false)}>
          {cancelText.back}
        </Button>
      </div>
    </section>
  )
}

function headerMeta(detail: ProbationDetail): string {
  if (detail.status === 'open') {
    return interpolate(text.meta, {
      day: detail.day,
      last: detail.lastDay,
      date: formatCalendarDate(detail.endsOn),
    })
  }
  return interpolate(text.closedOn, {
    status: probationMessages.situation[detail.status],
    date: detail.closedAt ? shortMoment(detail.closedAt) : formatCalendarDate(detail.endsOn),
  })
}

export function ProbationCard({
  detail,
  onSaved,
}: {
  detail: ProbationDetail
  onSaved: (detail: ProbationDetail) => void
}) {
  const [selected, setSelected] = useState(() => defaultCheckpoint(detail))
  const checkpoint =
    detail.checkpoints.find((candidate) => candidate.day === selected) ?? detail.checkpoints[0] ?? null
  const situation = situationOf(detail)
  return (
    <div className="pb-card">
      <div className="pb-card-head">
        <b>{text.title}</b>
        <span className="pb-status">
          <StatusDot status={situation.status} />
          {situation.label}
        </span>
        <span className="pb-card-meta e-num">{headerMeta(detail)}</span>
      </div>
      {detail.status === 'cancelled' && detail.cancelReason ? (
        <p className="pp-note pb-pad">{interpolate(cancelText.cancelled, { reason: detail.cancelReason })}</p>
      ) : null}
      {detail.checkpoints.length > 1 && checkpoint ? (
        <div className="pb-pad pb-tabs">
          <FilterTabs
            label={text.checkpoints}
            tabs={detail.checkpoints.map((candidate) => ({
              id: String(candidate.day),
              label: interpolate(text.checkpointTab, { day: candidate.day }),
            }))}
            value={String(checkpoint.day)}
            onChange={(id) => setSelected(Number(id))}
          />
          <span className="pb-checkpoint-status">{probationStatusLabel(checkpoint)}</span>
        </div>
      ) : null}
      {checkpoint ? <CheckpointView detail={detail} checkpoint={checkpoint} onSaved={onSaved} /> : null}
      <div className="pb-pad pb-stack pb-foot">
        <HiringEvidence hiring={detail.hiring} />
        <Activity activity={detail.activity} />
        <CancelBox detail={detail} onSaved={onSaved} />
      </div>
    </div>
  )
}

export const probationStatusLabel = (checkpoint: Checkpoint) =>
  checkpoint.held ? text.checkpointHeld : text.checkpointStatus[checkpoint.status]

export function ProbationSection({ resource }: { resource: Resource<ProbationDetail | null> }) {
  const [saved, setSaved] = useState<ProbationDetail | null>(null)
  if (resource.status === 'loading') return null
  if (resource.status === 'error' && isForbidden(resource.error)) return null
  if (resource.status === 'ready' && resource.data === null) return null
  const current = saved && resource.status === 'ready' ? { status: 'ready' as const, data: saved } : resource
  return (
    <section className="pp-section" aria-labelledby="pp-probation">
      <h2 className="pp-h" id="pp-probation">
        {probationMessages.list.title}
        <HelpTip label={text.whoReads} text={text.whoReadsText} />
      </h2>
      <ResourceView resource={current} loading={text.loading} shape="detail" rows={4} error={text.failure}>
        {(detail) => (detail ? <ProbationCard key={detail.id} detail={detail} onSaved={setSaved} /> : null)}
      </ResourceView>
    </section>
  )
}
