import { CaretRight } from '@phosphor-icons/react'
import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import { useResource } from '../../api/use-resource.js'
import { formatCalendarDate, interpolate } from '../../i18n/format.js'
import { useSession } from '../../session/session-context.js'
import { pageTitle } from '../../shell/page-header.js'
import { AiMark } from '../../ui/ai.js'
import { Button } from '../../ui/button.js'
import { ConfirmPopover } from '../../ui/confirm-popover.js'
import { Input, Textarea } from '../../ui/input.js'
import { ResourceView } from '../../ui/resource-view.js'
import { StatusDot } from '../../ui/status-dot.js'
import { finishGoal, type GoalDetail, type GoalText, loadGoal, managesGoals, saveGoal } from './api.js'
import { goalsMessages as t } from './messages.js'
import { Labeled, ProgressBar, requestError, UpdateForm } from './parts.js'
import { dotOf, percent, situation } from './view.js'

const shortMoment = (value: string) => formatCalendarDate(value.slice(0, 10))

export function GoalView({ initial }: { initial: GoalDetail }) {
  const [goal, setGoal] = useState(initial)
  const [text, setText] = useState<GoalText>({ title: goal.title, measure: goal.measure, why: goal.why })
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [dropping, setDropping] = useState(false)
  const dirty = text.title !== goal.title || text.measure !== goal.measure || text.why !== goal.why
  const run = async (action: () => Promise<GoalDetail>) => {
    setBusy(true)
    setError(null)
    setSaved(false)
    try {
      const next = await action()
      setGoal(next)
      setText({ title: next.title, measure: next.measure, why: next.why })
      return true
    } catch (caught) {
      setError(requestError(caught))
      return false
    } finally {
      setBusy(false)
    }
  }
  const editing = goal.canEdit && goal.status === 'active'
  return (
    <div className="gl-detail">
      <div className="gl-detail-head">
        <span className="gl-situation">
          <StatusDot status={dotOf(goal)} />
          {situation(goal)}
        </span>
        <span className="e-muted">
          {goal.team?.name ?? goal.person?.name}
          {' · '}
          {goal.cycle.name}
        </span>
      </div>
      {editing ? (
        <div className="gl-detail-edit">
          <Input
            aria-label={t.goal.title}
            value={text.title}
            maxLength={120}
            onChange={(event) => setText({ ...text, title: event.target.value })}
          />
          <Labeled label={t.goal.measure}>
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
          <Labeled label={t.goal.why}>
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
          {dirty || saved ? (
            <div className="gl-detail-save">
              <Button
                size="sm"
                disabled={busy || !dirty || text.title.trim() === ''}
                onClick={async () => {
                  if (await run(() => saveGoal(goal.id, text))) setSaved(true)
                }}
              >
                {saved && !dirty ? t.goal.saved : t.goal.save}
              </Button>
            </div>
          ) : null}
        </div>
      ) : (
        <>
          <h2 className="gl-detail-title">{goal.title}</h2>
          {goal.measure ? (
            <p>
              <span className="e-muted">{t.goal.measure}: </span>
              {goal.measure}
            </p>
          ) : null}
          {goal.why ? <p className="gl-detail-why">{goal.why}</p> : null}
        </>
      )}
      <ProgressBar value={goal.progress} label={t.update.progress} />
      {goal.note ? (
        <p className="gl-card-note">
          <AiMark />
          {goal.note}
        </p>
      ) : null}
      {goal.projected !== null && !goal.note ? (
        <p className="e-muted">{interpolate(t.goal.projected, { percent: percent(goal.projected) })}</p>
      ) : null}
      {goal.linkedPlan && goal.developmentPlanId ? (
        <Link className="gl-text-link" to={`/development/plans/${goal.developmentPlanId}`}>
          {t.goal.openPlan}
        </Link>
      ) : goal.linkedPlan ? (
        <p className="e-muted">{t.goal.linkedPlan}</p>
      ) : null}
      {goal.canUpdate ? (
        <section className="gl-section gl-section-update" aria-labelledby="gl-update-title">
          <h3 id="gl-update-title">{t.update.title}</h3>
          <UpdateForm goal={goal} primary onSaved={setGoal} />
        </section>
      ) : null}
      <section className="gl-section" aria-labelledby="gl-history">
        <h3 id="gl-history">{t.goal.history}</h3>
        {goal.updates.length === 0 ? (
          <p className="e-muted">
            {interpolate(t.goal.noHistory, {
              date: goal.nextUpdateOn ? formatCalendarDate(goal.nextUpdateOn) : '—',
            })}
          </p>
        ) : (
          <ol className="gl-history">
            {goal.updates.map((update) => (
              <li key={update.id}>
                <span className="gl-history-when e-num">{shortMoment(update.createdAt)}</span>
                <span className="gl-history-what">
                  <b className="e-num">{percent(update.progress)}</b> · {t.confidence[update.confidence]}
                  {update.author ? <span className="e-muted"> · {update.author.name}</span> : null}
                  {update.comment ? <span className="gl-history-comment">{update.comment}</span> : null}
                </span>
              </li>
            ))}
          </ol>
        )}
      </section>
      {goal.canFinish && goal.status === 'active' ? (
        <div className="gl-detail-finish">
          <Button size="sm" disabled={busy} onClick={() => void run(() => finishGoal(goal.id, 'done'))}>
            {t.goal.finishDone}
          </Button>
          <ConfirmPopover
            open={dropping}
            onOpenChange={setDropping}
            trigger={
              <Button size="sm" disabled={busy}>
                {t.goal.finishDropped}
              </Button>
            }
            title={t.goal.finishDropped}
            text={t.goal.dropConfirm}
            confirmLabel={t.goal.dropYes}
            cancelLabel={t.goal.dropNo}
            busy={busy}
            onConfirm={async () => {
              if (await run(() => finishGoal(goal.id, 'dropped'))) setDropping(false)
            }}
          />
        </div>
      ) : null}
      {error ? (
        <p className="e-field-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  )
}

export function GoalPage() {
  const { goalId = '' } = useParams()
  const session = useSession()
  const load = useCallback((signal: AbortSignal) => loadGoal(goalId)(signal), [goalId])
  const resource = useResource(load)
  const crumbTo = managesGoals(session) ? '/goals' : '/me/goals'
  const crumb = managesGoals(session) ? t.title : t.mine.title
  const title = resource.status === 'ready' ? resource.data.title : null
  useEffect(() => {
    document.title = pageTitle(title ?? crumb)
  }, [title, crumb])
  return (
    <>
      <header className="e-top">
        <nav aria-label={crumb} className="pp-crumb">
          <Link className="pp-crumb-link" to={crumbTo}>
            {crumb}
          </Link>
          {title ? (
            <>
              <CaretRight aria-hidden="true" />
              <span aria-current="page">{title}</span>
            </>
          ) : null}
        </nav>
      </header>
      <div className="e-body">
        <ResourceView resource={resource} loading={t.loading} shape="detail" error={t.failure}>
          {(loaded) => <GoalView key={loaded.id} initial={loaded} />}
        </ResourceView>
      </div>
    </>
  )
}
